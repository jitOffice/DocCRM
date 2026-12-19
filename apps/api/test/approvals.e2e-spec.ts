import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { closeTestApp, createTestApp, createTestUser, type TestContext } from './test-app';
import { seedCrm } from '../src/database/seeds/seed-crm';
import { seedFinance } from '../src/database/seeds/seed-finance';
import { RoleEntity } from '../src/database/entities/role.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { RolePermissionEntity } from '../src/database/entities/role-permission.entity';
import { PermissionEntity } from '../src/database/entities/permission.entity';
import { RoleDataScopeEntity } from '../src/database/entities/role-data-scope.entity';
import { UserEntity } from '../src/database/entities/user.entity';
import { DataShareEntity } from '../src/database/entities/data-share.entity';
import {
  ApprovalActionEntity,
  ApprovalInstanceEntity,
  ApprovalTemplateEntity,
} from '../src/approvals/approval.entities';
import { NotificationsService } from '../src/notifications/notifications.service';
describe('M1-F real MySQL approval engine / HTTP permissions / notifications', () => {
  let c: TestContext, customerId: string, roleId: string;
  const tokens: Record<string, string> = {},
    ids: Record<string, string> = {},
    password = 'Approval-Test-Only-2026!';
  const api = (
    who: string,
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    body?: object,
  ) =>
    request(c.app.getHttpServer())
      [method]('/api/v1/' + path)
      .auth(tokens[who], { type: 'bearer' })
      .send(body);
  const node = (users: string[], rule = 'ANY') => ({
    name: '业务审核',
    approverType: 'USER',
    approverIds: users.map((u) => ids[u]),
    rule,
  });
  async function template(type = 'quote', nodes = [node(['first']), node(['second'])]) {
    const row = (
      await api('admin', 'post', 'approvals/templates', {
        name: '隔离测试流程',
        description: '仅测试库',
        businessType: type,
        nodes,
      }).expect(201)
    ).body.data;
    await api('admin', 'post', 'approvals/templates/' + row.id + '/publish').expect(201);
    return row;
  }
  async function business(type = 'quote', name = '真实持久化测试' + randomUUID()) {
    return (
      await api('applicant', 'post', type === 'quote' ? 'quotes' : 'contracts', {
        name,
        customerId,
        ...(type === 'quote'
          ? {
              validUntil: '2099-12-31',
              items: [{ name: '服务', quantity: '2', unitPrice: '12.30' }],
            }
          : { amount: '24.60' }),
      }).expect(201)
    ).body.data;
  }
  async function submit(
    row: { id: string; version: number },
    t: { id: string },
    type = 'quote',
    previous?: string,
  ) {
    return (
      await api('applicant', 'post', 'approvals/submit', {
        businessType: type,
        businessId: row.id,
        expectedVersion: row.version,
        templateId: t.id,
        ...(previous ? { previousInstanceId: previous } : {}),
      }).expect(201)
    ).body.data;
  }
  async function detail(id: string, who = 'first') {
    return (await api(who, 'get', 'approvals/' + id).expect(200)).body.data;
  }
  async function decide(id: string, who: string, action = 'approve', opinion = '核对通过') {
    const d = await detail(id, who),
      task = d.tasks.find(
        (t: { approverId: string; status: string }) =>
          t.approverId === ids[who] && t.status === 'PENDING',
      );
    return api(who, 'post', 'approvals/' + id + '/' + action, { taskId: task.id, opinion }).expect(
      201,
    );
  }
  beforeAll(async () => {
    c = await createTestApp();
    await c.rbacSeed.seedDefaults();
    await seedCrm(c.dataSource);
    await seedFinance(c.dataSource);
    const role = await c.dataSource.getRepository(RoleEntity).save({
      code: 'ISOLATED_APPROVAL_TEST',
      name: '隔离测试授权',
      status: 'ACTIVE',
      isSystem: false,
    });
    roleId = role.id;
    const perms = await c.dataSource.getRepository(PermissionEntity).find();
    await c.dataSource
      .getRepository(RolePermissionEntity)
      .insert(
        perms
          .filter(
            (p) =>
              ['crm:customer:', 'crm:quote:', 'crm:contract:'].some((prefix) =>
                p.code.startsWith(prefix),
              ) ||
              (p.code.startsWith('approval:') && !p.code.includes(':template:')),
          )
          .map((p) => ({ roleId, permissionId: p.id })),
      );
    for (const resourceCode of ['customer', 'quote', 'contract'])
      for (const action of ['read', 'create', 'update', 'delete', 'share'])
        await c.dataSource
          .getRepository(RoleDataScopeEntity)
          .save({ roleId, resourceCode, action, scopeType: 'ALL', includeDescendants: false });
    for (const who of ['admin', 'applicant', 'first', 'second', 'outsider']) {
      const user = await createTestUser(c, who + '@approval.test', password, who);
      ids[who] = user.id;
      const assigned =
        who === 'admin'
          ? (await c.dataSource.getRepository(RoleEntity).findOneByOrFail({ code: 'SYS_ADMIN' })).id
          : roleId;
      await c.dataSource
        .getRepository(UserRoleEntity)
        .insert({ userId: user.id, roleId: assigned });
      tokens[who] = (
        await request(c.app.getHttpServer())
          .post('/api/v1/auth/login')
          .send({ email: who + '@approval.test', password })
          .expect(200)
      ).body.data.accessToken;
    }
    customerId = (
      await api('applicant', 'post', 'customers', {
        name: '审批测试客户',
        status: 'PROSPECT',
      }).expect(201)
    ).body.data.id;
  }, 90000);
  afterAll(async () => {
    if (c) await closeTestApp(c);
  });
  it('creates and publishes nodes; freezes a quote; advances sequentially; commits quote status and one result notification', async () => {
    const t = await template(),
      row = await business('quote', '审批'.repeat(95) + '单'),
      i = await submit(row, t);
    await api('applicant', 'patch', 'quotes/' + row.id, {
      expectedVersion: 1,
      name: '非法变更',
    }).expect(409);
    await api('applicant', 'delete', 'quotes/' + row.id).expect(409);
    await api('applicant', 'post', 'quotes/' + row.id + '/status', { status: 'SENT' }).expect(409);
    const initial = await detail(i.id);
    expect(initial.tasks).toHaveLength(1);
    expect(initial.snapshot.totalAmount).toBe('24.60');
    await api('second', 'post', 'approvals/' + i.id + '/approve', {
      taskId: initial.tasks[0].id,
      opinion: '',
    }).expect(404);
    await decide(i.id, 'first');
    expect((await detail(i.id, 'second')).currentNode).toBe(1);
    await decide(i.id, 'second');
    expect((await detail(i.id)).status).toBe('APPROVED');
    const quote = (await api('applicant', 'get', 'quotes/' + row.id).expect(200)).body.data;
    expect(quote.status).toBe('SENT');
    expect(quote.approvalStatus).toBe('APPROVED');
    const notices = (await api('applicant', 'get', 'notifications').expect(200)).body.data;
    expect(
      notices.items.filter(
        (n: { resourceId: string; kind: string }) =>
          n.resourceId === i.id && n.kind === 'APPROVAL_APPROVED',
      ),
    ).toHaveLength(1);
    expect(notices.unread).toBeGreaterThan(0);
    expect(
      (await api('first', 'get', 'approvals/processed').expect(200)).body.data.items.some(
        (x: { id: string }) => x.id === i.id,
      ),
    ).toBe(true);
  });
  it('preserves rejection history, immutable snapshots and previous linkage; contract approval never forges signing', async () => {
    const t = await template('contract', [node(['first'])]),
      row = await business('contract'),
      i = await submit(row, t, 'contract');
    await decide(i.id, 'first', 'reject', '请补充合同条款');
    const rejectedNotices = (await api('applicant', 'get', 'notifications').expect(200)).body.data;
    expect(
      rejectedNotices.items.some(
        (n: { resourceId: string; kind: string }) =>
          n.resourceId === i.id && n.kind === 'APPROVAL_REJECTED',
      ),
    ).toBe(true);
    const changed = (
      await api('applicant', 'patch', 'contracts/' + row.id, {
        expectedVersion: 1,
        name: '补充条款后合同',
      }).expect(200)
    ).body.data;
    const next = await submit(changed, t, 'contract', i.id);
    expect(next.previousInstanceId).toBe(i.id);
    expect((await detail(i.id)).snapshot.name).toBe(row.name);
    await decide(next.id, 'first');
    const contract = (await api('applicant', 'get', 'contracts/' + row.id).expect(200)).body.data;
    expect(contract.status).toBe('DRAFT');
    expect(contract.approvalStatus).toBe('APPROVED');
    await api('applicant', 'post', 'contracts/' + row.id + '/status', { status: 'SIGNED' }).expect(
      400,
    );
    expect(
      (await detail(i.id)).actions.some((a: { opinion: string }) => a.opinion === '请补充合同条款'),
    ).toBe(true);
  });
  it('withdraws atomically, cancels tasks, rejects stale actions and duplicate withdrawal, preserves history after archive', async () => {
    const t = await template(),
      row = await business(),
      i = await submit(row, t),
      d = await detail(i.id);
    await api('applicant', 'post', 'approvals/' + i.id + '/withdraw', {
      opinion: '修改资料',
    }).expect(201);
    expect(
      (await detail(i.id)).tasks.every((x: { status: string }) => x.status === 'CANCELLED'),
    ).toBe(true);
    const withdrawnNotices = (await api('first', 'get', 'notifications').expect(200)).body.data;
    expect(
      withdrawnNotices.items.some(
        (n: { resourceId: string; kind: string }) =>
          n.resourceId === i.id && n.kind === 'APPROVAL_WITHDRAWN',
      ),
    ).toBe(true);
    await api('first', 'post', 'approvals/' + i.id + '/approve', {
      taskId: d.tasks[0].id,
      opinion: '',
    }).expect(409);
    await api('applicant', 'post', 'approvals/' + i.id + '/withdraw', { opinion: '重复' }).expect(
      409,
    );
    await api('applicant', 'delete', 'quotes/' + row.id).expect(200);
    expect((await detail(i.id, 'applicant')).snapshot.name).toBe(row.name);
  });
  it('keeps assigned contract and quote approvals visible when only the business records are shared', async () => {
    const legalRole = await c.dataSource
      .getRepository(RoleEntity)
      .findOneByOrFail({ code: 'LEGAL' });
    const legal = await createTestUser(c, 'legal@approval.test', password, 'Legal Test User');
    ids.legal = legal.id;
    await c.dataSource
      .getRepository(UserRoleEntity)
      .insert({ userId: legal.id, roleId: legalRole.id });
    const quoteRead = await c.dataSource
      .getRepository(PermissionEntity)
      .findOneByOrFail({ code: 'crm:quote:read' });
    const grants = c.dataSource.getRepository(RolePermissionEntity);
    if (!(await grants.findOneBy({ roleId: legalRole.id, permissionId: quoteRead.id })))
      await grants.insert({ roleId: legalRole.id, permissionId: quoteRead.id });
    const scopes = c.dataSource.getRepository(RoleDataScopeEntity);
    const quoteScope = { roleId: legalRole.id, resourceCode: 'quote', action: 'read' };
    if (await scopes.findOneBy(quoteScope))
      await scopes.update(quoteScope, { scopeType: 'SELF', includeDescendants: false });
    else await scopes.save({ ...quoteScope, scopeType: 'SELF', includeDescendants: false });
    const customerScope = { roleId: legalRole.id, resourceCode: 'customer', action: 'read' };
    if (await scopes.findOneBy(customerScope))
      await scopes.update(customerScope, { scopeType: 'SHARED', includeDescendants: false });
    else await scopes.save({ ...customerScope, scopeType: 'SHARED', includeDescendants: false });
    tokens.legal = (
      await request(c.app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'legal@approval.test', password })
        .expect(200)
    ).body.data.accessToken;
    const contractRow = await business('contract', 'Shared Contract ' + randomUUID());
    const quoteRow = await business('quote', 'Shared Quote ' + randomUUID());
    const shares = c.dataSource.getRepository(DataShareEntity);
    await shares.save([
      {
        resourceCode: 'contract',
        resourceId: contractRow.id,
        action: 'read',
        granteeType: 'USER',
        granteeId: legal.id,
        grantedBy: ids.applicant,
        expiresAt: null,
      },
      {
        resourceCode: 'quote',
        resourceId: quoteRow.id,
        action: 'read',
        granteeType: 'USER',
        granteeId: legal.id,
        grantedBy: ids.applicant,
        expiresAt: null,
      },
    ]);
    expect(
      await shares.countBy({
        resourceCode: 'customer',
        resourceId: customerId,
        granteeType: 'USER',
        granteeId: legal.id,
      }),
    ).toBe(0);
    const contractTemplate = await template('contract', [node(['legal'])]);
    const quoteTemplate = await template('quote', [node(['legal'])]);
    const contractApproval = await submit(contractRow, contractTemplate, 'contract');
    const quoteApproval = await submit(quoteRow, quoteTemplate, 'quote');
    const inbox = (await api('legal', 'get', 'approvals/inbox').expect(200)).body.data;
    expect(inbox.items.map((item: { id: string }) => item.id)).toEqual(
      expect.arrayContaining([contractApproval.id, quoteApproval.id]),
    );
    expect(
      (await api('legal', 'get', 'approvals/' + contractApproval.id).expect(200)).body.data.snapshot
        .name,
    ).toBe(contractRow.name);
    expect(
      (await api('legal', 'get', 'approvals/' + quoteApproval.id).expect(200)).body.data.snapshot
        .name,
    ).toBe(quoteRow.name);
    const notices = (await api('legal', 'get', 'notifications').expect(200)).body.data;
    expect(
      notices.items.filter((item: { resourceId: string }) =>
        [contractApproval.id, quoteApproval.id].includes(item.resourceId),
      ),
    ).toHaveLength(2);
    expect(notices.unread).toBeGreaterThanOrEqual(2);
    // The direct record shares still grant only the individual contract/quote, not the customer archive.
    await api('legal', 'get', 'contracts/' + contractRow.id).expect(200);
    await api('legal', 'get', 'quotes/' + quoteRow.id).expect(200);
    await api('legal', 'get', 'customers/' + customerId).expect(404);
    const unsharedContract = await business('contract', 'Unshared Contract ' + randomUUID());
    await api('legal', 'get', 'contracts/' + unsharedContract.id).expect(404);
    await api('outsider', 'get', 'approvals/' + contractApproval.id).expect(404);
    const outsiderInbox = (await api('outsider', 'get', 'approvals/inbox').expect(200)).body.data;
    expect(
      outsiderInbox.items.some((item: { id: string }) =>
        [contractApproval.id, quoteApproval.id].includes(item.id),
      ),
    ).toBe(false);
    const outsiderNotices = (await api('outsider', 'get', 'notifications').expect(200)).body.data;
    expect(
      outsiderNotices.items.some((item: { resourceId: string }) =>
        [contractApproval.id, quoteApproval.id].includes(item.resourceId),
      ),
    ).toBe(false);
  });
  it('denies unrelated ID access, admin data bypass and unassigned tasks; rechecks business scopes', async () => {
    const t = await template('quote', [node(['first', 'second'], 'ALL')]),
      row = await business(),
      i = await submit(row, t),
      d = await detail(i.id);
    await api('outsider', 'get', 'approvals/' + i.id).expect(404);
    await api('admin', 'get', 'approvals/' + i.id).expect(403);
    await api('outsider', 'post', 'approvals/' + i.id + '/approve', {
      taskId: d.tasks[0].id,
      opinion: '',
    }).expect(404);
    await api('first', 'post', 'approvals/' + i.id + '/approve', {
      taskId: d.tasks.find((t: { approverId: string }) => t.approverId === ids.second).id,
      opinion: '',
    }).expect(403);
    await c.dataSource
      .getRepository(RoleDataScopeEntity)
      .update({ roleId, resourceCode: 'quote', action: 'read' }, { scopeType: 'SELF' });
    // Workflow participation keeps the approval snapshot visible; the live quote remains independently scoped.
    await api('first', 'get', 'approvals/' + i.id).expect(200);
    await api('first', 'get', 'quotes/' + row.id).expect(404);
    await c.dataSource
      .getRepository(RoleDataScopeEntity)
      .update({ roleId, resourceCode: 'quote', action: 'read' }, { scopeType: 'ALL' });
    await api('applicant', 'post', 'approvals/' + i.id + '/withdraw', {
      opinion: '结束测试',
    }).expect(201);
  });
  it('ANY concurrent approvals complete once; duplicate submission and task processing cannot succeed twice', async () => {
    const t = await template('quote', [node(['first', 'second'])]),
      row = await business();
    const submissions = await Promise.all(
      [1, 2].map(() =>
        api('applicant', 'post', 'approvals/submit', {
          businessType: 'quote',
          businessId: row.id,
          expectedVersion: 1,
          templateId: t.id,
        }),
      ),
    );
    expect(submissions.map((r) => r.status).sort()).toEqual([201, 409]);
    const i = submissions.find((r) => r.status === 201)!.body.data,
      d = await detail(i.id);
    const responses = await Promise.all(
      d.tasks.map((task: { id: string; approverId: string }) =>
        api(
          task.approverId === ids.first ? 'first' : 'second',
          'post',
          'approvals/' + i.id + '/approve',
          { taskId: task.id, opinion: '并发' },
        ),
      ),
    );
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await detail(i.id)).tasks.map((t: { status: string }) => t.status).sort()).toEqual([
      'APPROVED',
      'SKIPPED',
    ]);
    await api('first', 'post', 'approvals/' + i.id + '/approve', {
      taskId: d.tasks[0].id,
      opinion: '重复',
    }).expect(409);
  });
  it('ALL concurrent approvals wait for every assigned user and commit one completion', async () => {
    const t = await template('quote', [node(['first', 'second'], 'ALL')]),
      i = await submit(await business(), t),
      d = await detail(i.id);
    const responses = await Promise.all(
      d.tasks.map((task: { id: string; approverId: string }) =>
        api(
          task.approverId === ids.first ? 'first' : 'second',
          'post',
          'approvals/' + i.id + '/approve',
          { taskId: task.id, opinion: '会签' },
        ),
      ),
    );
    expect(responses.map((r) => r.status)).toEqual([201, 201]);
    expect((await detail(i.id)).status).toBe('APPROVED');
    expect(
      await c.dataSource
        .getRepository(ApprovalActionEntity)
        .countBy({ instanceId: i.id, action: 'APPROVE' }),
    ).toBe(2);
  });
  it('version changes and disable leave executing workflow unchanged; notification retry is idempotent', async () => {
    const t = await template('quote', [node(['first'])]),
      i = await submit(await business(), t);
    const current = (await api('admin', 'get', 'approvals/templates/' + t.id).expect(200)).body
      .data;
    const revised = (
      await api('admin', 'patch', 'approvals/templates/' + t.id, {
        name: '新版本',
        description: '新流程',
        businessType: 'quote',
        nodes: [node(['second'])],
        expectedUpdatedAt: current.updatedAt,
      }).expect(200)
    ).body.data;
    expect(revised.version).toBe(2);
    await api('admin', 'post', 'approvals/templates/' + revised.id + '/publish').expect(201);
    await api('admin', 'post', 'approvals/templates/' + revised.id + '/disable').expect(201);
    expect((await detail(i.id)).workflow[0].users[0].id).toBe(ids.first);
    const service = c.app.get(NotificationsService);
    await service.scan();
    await service.scan();
    const rows = await c.dataSource.query(
      'SELECT COUNT(*) total FROM sys_notification WHERE resource_id=? AND recipient_id=?',
      [i.id, ids.first],
    );
    expect(Number(rows[0].total)).toBe(1);
    await decide(i.id, 'first');
    await expect(
      c.dataSource.getRepository(ApprovalTemplateEntity).delete(t.id),
    ).rejects.toBeDefined();
  });
  it('rolls back a final approval when the business transition becomes invalid', async () => {
    const t = await template('quote', [node(['first'])]),
      row = await business(),
      i = await submit(row, t),
      d = await detail(i.id);
    await c.dataSource.query('UPDATE quote SET valid_until=? WHERE id=?', ['2000-01-01', row.id]);
    await api('first', 'post', 'approvals/' + i.id + '/approve', {
      taskId: d.tasks[0].id,
      opinion: '已核对',
    }).expect(400);
    const current = await detail(i.id);
    expect(current.status).toBe('PENDING');
    expect(current.tasks[0].status).toBe('PENDING');
    expect(current.actions).toHaveLength(1);
    const businessRow = (await api('applicant', 'get', 'quotes/' + row.id).expect(200)).body.data;
    expect(businessRow.status).toBe('DRAFT');
    expect(businessRow.approvalStatus).toBe('PENDING');
    await api('applicant', 'post', 'approvals/' + i.id + '/withdraw', {
      opinion: '修正过期报价',
    }).expect(201);
  });
  it('starts a linked approval for a new content version after a previous approval', async () => {
    const t = await template('contract', [node(['first'])]),
      row = await business('contract'),
      i = await submit(row, t, 'contract');
    await decide(i.id, 'first');
    const changed = (
      await api('applicant', 'patch', 'contracts/' + row.id, {
        expectedVersion: 1,
        name: '获批后新内容版本',
      }).expect(200)
    ).body.data;
    const next = await submit(changed, t, 'contract', i.id);
    expect(next.previousInstanceId).toBe(i.id);
    expect(next.businessVersion).toBe(2);
    expect((await detail(i.id)).status).toBe('APPROVED');
    await api('applicant', 'post', 'approvals/' + next.id + '/withdraw', {
      opinion: '结束修订测试',
    }).expect(201);
  });
  it('disabled approvers fail closed and applicant can recover by withdrawal; role membership resolves real active users', async () => {
    const t = await template('contract', [node(['first'])]),
      i = await submit(await business('contract'), t, 'contract'),
      d = await detail(i.id);
    await c.dataSource.getRepository(UserEntity).update(ids.first, { status: 'DISABLED' });
    await api('first', 'post', 'approvals/' + i.id + '/approve', {
      taskId: d.tasks[0].id,
      opinion: '',
    }).expect(401);
    await api('applicant', 'post', 'approvals/' + i.id + '/withdraw', {
      opinion: '审批人停用',
    }).expect(201);
    await c.dataSource.getRepository(UserEntity).update(ids.first, { status: 'ACTIVE' });
    const rt = await template('contract', [
      { name: '角色评审', approverType: 'ROLE', approverIds: [roleId], rule: 'ANY' },
    ]);
    const next = await submit(await business('contract'), rt, 'contract');
    expect((await detail(next.id)).workflow[0].users.length).toBe(4);
    await api('applicant', 'post', 'approvals/' + next.id + '/withdraw', {
      opinion: '结束角色测试',
    }).expect(201);
    expect(await c.dataSource.getRepository(ApprovalInstanceEntity).count()).toBeGreaterThan(5);
  });
});
