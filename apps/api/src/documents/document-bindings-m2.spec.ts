import type { DataSource } from 'typeorm';
import { DocumentBindingsService } from './document-bindings.service';
import { BusinessDocumentBindingEntity } from './business-document-binding.entity';
import { BusinessDocumentBindingSourceEntity } from './business-document-binding-source.entity';
import { UserEntity } from '../database/entities/user.entity';
import type { CrmService } from '../crm/crm.service';
import type { FinanceService } from '../finance/finance.service';
import type { PermissionService } from '../rbac/permission.service';
import type { DataScopeService } from '../rbac/data-scope.service';
import type { TraceContextService } from '../common/utils/trace-context.service';
import type {
  JitwordSessionService,
  CreateJitwordSessionInput,
} from '../jitword/jitword-session.service';
import type { JitwordClient } from '../jitword/jitword.client';

function setup() {
  let active = true;
  const row = {
    id: 'binding-1',
    businessType: 'customer',
    businessId: 'customer-1',
    docId: 'doc-1',
    status: 'ACTIVE',
  };
  const audit = { save: jest.fn(async (v: unknown) => v) };
  const db = {
    getRepository: (t: unknown) =>
      t === BusinessDocumentBindingSourceEntity
        ? { find: jest.fn(async () => []) }
        : t === UserEntity
          ? { findOneBy: jest.fn(async () => (active ? { id: 'current-user' } : null)) }
          : t === BusinessDocumentBindingEntity
            ? { findOne: jest.fn(async () => row) }
            : audit,
  };
  const owner = {
    id: 'customer-1',
    ownerId: 'owner',
    departmentId: null,
    teamId: null,
    status: 'DRAFT',
  };
  const crm = { get: jest.fn(async () => owner) };
  const permissions = { hasPermission: jest.fn(async () => true) };
  const scopes = {
    assertCanAccess: jest.fn(async () => undefined),
    canAccess: jest.fn(async () => true),
  };
  const sessions = {
    issueForBinding: jest.fn(async (input: CreateJitwordSessionInput) => ({
      permission: await input.authorize(),
    })),
  };
  const client = {
    createDocument: jest.fn(async (_input: unknown) => ({ docId: 'new-remote-doc' })),
  };
  const service = new DocumentBindingsService(
    db as unknown as DataSource,
    crm as unknown as CrmService,
    crm as unknown as FinanceService,
    permissions as unknown as PermissionService,
    scopes as unknown as DataScopeService,
    { getTraceId: () => 'trace' } as TraceContextService,
    sessions as unknown as JitwordSessionService,
    client as unknown as JitwordClient,
  );
  return {
    service,
    row,
    crm,
    owner,
    audit,
    permissions,
    scopes,
    sessions,
    client,
    disable: () => {
      active = false;
    },
  };
}
const dto = {
  businessType: 'customer' as const,
  businessId: 'customer-1',
  name: '测试文档',
  category: 'OTHER' as const,
};
describe('M2 CRM binding authorization (unit doubles)', () => {
  it('derives read-only permissions from the current user scope and never from the document creator', async () => {
    const h = setup();
    h.scopes.canAccess.mockResolvedValue(false);
    const result = await h.service.issueSession(
      'binding-1',
      'current-user',
      '当前用户',
      'http://localhost:5173',
    );
    expect(result.permission).toBe('READ');
    expect(h.sessions.issueForBinding).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: 'current-user', displayName: '当前用户' }),
    );
  });
  it('returns current CRM permission without issuing an extra JitWord ticket', async () => {
    const h = setup();
    await expect(h.service.getPermission('binding-1', 'current-user')).resolves.toEqual({
      canView: true,
      permission: 'EDIT',
    });
    expect(h.sessions.issueForBinding).not.toHaveBeenCalled();
  });

  it('reports read-only when update permission or data scope is removed', async () => {
    const h = setup();
    h.permissions.hasPermission.mockResolvedValue(false);
    await expect(h.service.getPermission('binding-1', 'current-user')).resolves.toEqual({
      canView: true,
      permission: 'READ',
    });
    h.permissions.hasPermission.mockResolvedValue(true);
    h.scopes.canAccess.mockResolvedValue(false);
    await expect(h.service.getPermission('binding-1', 'current-user')).resolves.toEqual({
      canView: true,
      permission: 'READ',
    });
  });

  it('rechecks account activation inside the ticket authorization callback', async () => {
    const h = setup();
    h.disable();
    await expect(
      h.service.issueSession('binding-1', 'current-user', '当前用户', 'http://localhost:5173'),
    ).rejects.toThrow('已停用');
  });
  it('refuses remote creation before touching JitWord when CRM denies editing', async () => {
    const h = setup();
    h.permissions.hasPermission.mockResolvedValue(false);
    await expect(
      h.service.createRemote(dto, 'current-user', 'http://localhost:5173'),
    ).rejects.toThrow('没有编辑');
    expect(h.client.createDocument).not.toHaveBeenCalled();
  });
  it('checks current authorization again after remote creation and records an orphan recovery identifier', async () => {
    const h = setup();
    h.client.createDocument.mockImplementationOnce(async () => {
      h.disable();
      return { docId: 'orphan-doc' };
    });
    await expect(
      h.service.createRemote(dto, 'current-user', 'http://localhost:5173'),
    ).rejects.toThrow('关联未完成');
    expect(h.audit.save).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'jitword.document.binding_failed',
        result: 'FAILURE',
        metadata: expect.objectContaining({ docId: 'orphan-doc' }),
      }),
    );
  });
});

describe('Snapshot export ticket uses CRM authorization', () => {
  it('uses the current actor and a read-only export ticket even for an editor', async () => {
    const h = setup();
    const r = await h.service.issueExportSession(
      'binding-1',
      'current-user',
      '当前用户',
      'http://localhost:5173',
    );
    expect(r.permission).toBe('READ');
    expect(h.sessions.issueForBinding).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: 'current-user', displayName: '当前用户' }),
    );
  });
  it('dynamically rejects lost edit scope before issuing an export ticket', async () => {
    const h = setup();
    h.scopes.assertCanAccess.mockRejectedValue(new Error('数据范围已变化'));
    await expect(
      h.service.issueExportSession(
        'binding-1',
        'current-user',
        '当前用户',
        'http://localhost:5173',
      ),
    ).rejects.toThrow();
    expect(h.sessions.issueForBinding).not.toHaveBeenCalled();
  });
  it('refuses exports when contract status becomes read-only', async () => {
    const h = setup();
    h.row.businessType = 'contract';
    h.owner.status = 'APPROVED';
    await expect(
      h.service.issueExportSession(
        'binding-1',
        'current-user',
        '当前用户',
        'http://localhost:5173',
      ),
    ).rejects.toThrow('仅允许查看');
  });
});
