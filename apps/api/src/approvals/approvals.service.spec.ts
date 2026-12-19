import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';
import { ApprovalsService } from './approvals.service';
import { ApprovalTemplateEntity, ApprovalTemplateNodeEntity } from './approval.entities';
import type { FinanceService } from '../finance/finance.service';
import type { CrmService } from '../crm/crm.service';
import type { PermissionService } from '../rbac/permission.service';
import type { TraceContextService } from '../common/utils/trace-context.service';
describe('approval configuration service', () => {
  const node = {
    name: '合同评审',
    approverType: 'USER' as const,
    approverIds: ['user'],
    rule: 'ALL' as const,
  };
  function context() {
    const users = [{ id: 'user', displayName: '审批人' }],
      row = {
        id: 'template',
        familyId: 'template',
        version: 1,
        status: 'DRAFT',
        businessType: 'contract',
      };
    const repository = {
      findBy: jest.fn().mockResolvedValue(users),
      find: jest.fn().mockResolvedValue(users),
      findOneBy: jest.fn().mockResolvedValue(users[0]),
      save: jest.fn().mockImplementation(async (r) => r),
      create: jest.fn().mockImplementation((r) => r),
    };
    const templateRepo = {
      findOneBy: jest.fn().mockResolvedValue(row),
      findOneOrFail: jest.fn().mockResolvedValue(row),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    const nodesRepo = { find: jest.fn().mockResolvedValue([node]) };
    const manager = {
      getRepository: jest
        .fn()
        .mockImplementation((entity) =>
          entity === ApprovalTemplateEntity
            ? templateRepo
            : entity === ApprovalTemplateNodeEntity
              ? nodesRepo
              : repository,
        ),
    } as unknown as EntityManager;
    const db = {
      getRepository: () => repository,
      transaction: jest.fn().mockImplementation(async (_isolation, fn) => fn(manager)),
    } as unknown as DataSource;
    const permissions = {
      hasPermission: jest.fn().mockResolvedValue(true),
      hasAllPermissions: jest.fn().mockResolvedValue(true),
    };
    const s = new ApprovalsService(
      db,
      {} as FinanceService,
      {} as import('../finance/amendment.service').ContractAmendmentsService,
      {} as CrmService,
      permissions as unknown as PermissionService,
      { getTraceId: () => null } as unknown as TraceContextService,
    );
    return { s, manager, repository, templateRepo, nodesRepo, permissions, row };
  }
  it('publishes a validated draft with a transactional audit record', async () => {
    const c = context();
    await c.s.templateStatus('template', 'actor', true);
    expect(c.templateRepo.update).toHaveBeenCalledWith('template', { status: 'PUBLISHED' });
    expect(c.repository.save).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'approval.template_published' }),
    );
  });
  it('rejects publication of an already published version', async () => {
    const c = context();
    c.row.status = 'PUBLISHED';
    await expect(c.s.templateStatus('template', 'actor', true)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(c.templateRepo.update).not.toHaveBeenCalled();
  });
  it('refuses management without explicit permission', async () => {
    const c = context();
    c.permissions.hasPermission.mockResolvedValue(false);
    await expect(c.s.templateStatus('template', 'actor', true)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
  it('does not publish a node with missing active users', async () => {
    const c = context();
    c.repository.find.mockResolvedValue([]);
    await expect(c.s.templateStatus('template', 'actor', true)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(c.templateRepo.update).not.toHaveBeenCalled();
  });
  it('does not publish a node whose approver lacks decision permission', async () => {
    const c = context();
    c.permissions.hasAllPermissions.mockResolvedValue(false);
    await expect(c.s.templateStatus('template', 'actor', true)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
  it('validates the entire node configuration and empty workflow before persistence', async () => {
    for (const nodes of [[], [{ ...node, name: ' ' }], [{ ...node, approverIds: [] }]]) {
      const c = context();
      await expect(
        c.s.saveTemplate('actor', {
          name: '模板',
          businessType: 'contract',
          description: '',
          nodes,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(c.repository.save).not.toHaveBeenCalled();
    }
  });
  it('disables only a published version without changing node configuration', async () => {
    const c = context();
    c.row.status = 'PUBLISHED';
    await c.s.templateStatus('template', 'actor', false);
    expect(c.templateRepo.update).toHaveBeenCalledWith('template', { status: 'DISABLED' });
    expect(c.nodesRepo.find).toHaveBeenCalled();
  });
});
