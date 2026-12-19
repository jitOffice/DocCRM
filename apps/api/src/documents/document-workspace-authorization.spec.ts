import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { validate } from 'class-validator';
import type { DataSource } from 'typeorm';
import { CrmService, CRM_ENTITIES } from '../crm/crm.service';
import { DocumentBindingsService } from './document-bindings.service';
import { DocumentBindingQueryDto } from './document-bindings.dto';
import type { PermissionService } from '../rbac/permission.service';
import type { DataScopeService } from '../rbac/data-scope.service';
import type { FinanceService } from '../finance/finance.service';
import type { TraceContextService } from '../common/utils/trace-context.service';
import type { JitwordSessionService } from '../jitword/jitword-session.service';
import type { JitwordClient } from '../jitword/jitword.client';
import type { LocalDocumentsService } from './local-documents.service';
import type { AuditService } from '../logging/audit.service';

const id = '4b7cb846-fd3a-4381-9448-88094bbe7e0d';
function setup() {
  let allowed = true;
  const qb = {
    andWhere: jest.fn().mockReturnThis(),
    getOne: jest.fn(async () => (allowed ? { id, ownerId: 'owner' } : null)),
    expressionMap: { mainAlias: { metadata: { findColumnWithPropertyName: () => false } } },
  };
  const manager = { getRepository: jest.fn(() => ({ createQueryBuilder: jest.fn(() => qb) })) };
  const db = {
    manager,
    getRepository: jest.fn(() => ({ find: jest.fn(async () => []) })),
  };
  const scopes = {
    hasAdminAllRead: jest.fn(async () => false),
    applyQueryScope: jest.fn(async () => undefined),
  };
  const permissions = { hasPermission: jest.fn(async () => true) };
  const crm = new CrmService(
    db as unknown as DataSource,
    scopes as unknown as DataScopeService,
    permissions as unknown as PermissionService,
    {} as TraceContextService,
    {} as AuditService,
    {} as JitwordSessionService,
  );
  const local = { list: jest.fn() };
  const bindings = new DocumentBindingsService(
    db as unknown as DataSource,
    crm,
    {} as FinanceService,
    permissions as unknown as PermissionService,
    scopes as unknown as DataScopeService,
    {} as TraceContextService,
    {} as JitwordSessionService,
    {} as JitwordClient,
    undefined,
    undefined,
    undefined,
    local as unknown as LocalDocumentsService,
  );
  return {
    crm,
    bindings,
    db,
    qb,
    manager,
    scopes,
    permissions,
    local,
    deny: () => {
      allowed = false;
    },
  };
}
describe('document workspace type and permission isolation', () => {
  it.each(['lead', 'customer', 'opportunity'] as const)(
    'queries only the %s repository with the original user and ID',
    async (kind) => {
      const h = setup();
      await h.crm.get(kind, id, 'ordinary-user');
      expect(h.manager.getRepository).toHaveBeenCalledWith(CRM_ENTITIES[kind]);
      expect(h.manager.getRepository).toHaveBeenCalledTimes(1);
      expect(h.scopes.applyQueryScope).toHaveBeenCalledWith('ordinary-user', kind, 'read', h.qb);
      expect(h.qb.andWhere).toHaveBeenCalledWith('record.id = :recordId', { recordId: id });
    },
  );
  it.each(['lead', 'customer', 'opportunity'] as const)(
    'rejects an out-of-scope ordinary user before reading %s attachments',
    async (businessType) => {
      const h = setup();
      h.deny();
      await expect(
        h.bindings.workspace({ businessType, businessId: id }, 'ordinary-outsider'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(h.local.list).not.toHaveBeenCalled();
      expect(h.db.getRepository).not.toHaveBeenCalled();
      expect(h.manager.getRepository).toHaveBeenCalledTimes(1);
    },
  );
  it('preserves missing read permission as 403', async () => {
    const h = setup();
    h.permissions.hasPermission.mockResolvedValue(false);
    await expect(
      h.bindings.workspace({ businessType: 'customer', businessId: id }, 'ordinary-user'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(h.local.list).not.toHaveBeenCalled();
  });
  it.each([
    { businessType: 'contact', businessId: id },
    { businessType: 'lead', businessId: 'bad-id' },
  ])('rejects invalid workspace parameters at DTO validation', async (query) => {
    expect(await validate(Object.assign(new DocumentBindingQueryDto(), query))).not.toHaveLength(0);
  });
});
