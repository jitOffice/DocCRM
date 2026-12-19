import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createTestApp, createTestUser, closeTestApp, TestContext } from './test-app';
import { seedCrm } from '../src/database/seeds/seed-crm';
import { seedFinance } from '../src/database/seeds/seed-finance';
import { RoleEntity } from '../src/database/entities/role.entity';
import { RolePermissionEntity } from '../src/database/entities/role-permission.entity';
import { RoleDataScopeEntity } from '../src/database/entities/role-data-scope.entity';
import { PermissionEntity } from '../src/database/entities/permission.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { UserEntity } from '../src/database/entities/user.entity';
import { DepartmentEntity } from '../src/database/entities/department.entity';
import { ContractEntity } from '../src/finance/entities/contract.entity';
import { ContractRevisionEntity } from '../src/finance/entities/contract_revision.entity';
import { NotificationEntity } from '../src/notifications/notification.entity';
describe('M6 phase 1 / real isolated MySQL approval, BI, handover, lifecycle', () => {
  let c: TestContext,
    customer: string,
    contract: string,
    template: string,
    project: string,
    plan: string,
    receipt: string;
  const tokens: Record<string, string> = {},
    ids: Record<string, string> = {},
    departments: Record<string, string> = {};
  const api = (who: string, method: 'get' | 'post' | 'patch', path: string, body?: object) =>
    request(c.app.getHttpServer())
      [method]('/api/v1/' + path)
      .auth(tokens[who], { type: 'bearer' })
      .send(body);
  const createAmendment = async (proposed: object = { description: '正式条款调整' }) =>
    (
      await api('owner', 'post', `contracts/${contract}/amendments`, {
        expectedVersion: (
          await c.dataSource.getRepository(ContractEntity).findOneByOrFail({ id: contract })
        ).version,
        reason: '真实业务调整依据',
        proposed,
      }).expect(201)
    ).body.data;
  const submit = async (row: any) =>
    (
      await api('owner', 'post', 'approvals/submit', {
        businessType: 'contract_amendment',
        businessId: row.id,
        expectedVersion: row.version,
        templateId: template,
        ...(row.approvalInstanceId ? { previousInstanceId: row.approvalInstanceId } : {}),
      }).expect(201)
    ).body.data;
  const decide = async (instance: string, action = 'approve') => {
    const detail = (await api('reviewer', 'get', 'approvals/' + instance).expect(200)).body.data;
    expect(detail.snapshot.originalSnapshot.id).toBe(contract);
    return api('reviewer', 'post', `approvals/${instance}/${action}`, {
      taskId: detail.tasks.find((t: any) => t.approverId === ids.reviewer).id,
      opinion: '核查真实业务依据',
    }).expect(201);
  };
  beforeAll(async () => {
    c = await createTestApp();
    await c.rbacSeed.seedDefaults();
    await seedCrm(c.dataSource);
    await seedFinance(c.dataSource);
    const role = await c.dataSource
      .getRepository(RoleEntity)
      .save({ code: 'M6_TEST_ALL', name: '独立测试授权', status: 'ACTIVE', isSystem: false });
    const read = await c.dataSource
      .getRepository(RoleEntity)
      .save({ code: 'M6_TEST_READ', name: '独立只读测试', status: 'ACTIVE', isSystem: false });
    for (const p of await c.dataSource.getRepository(PermissionEntity).find()) {
      await c.dataSource
        .getRepository(RolePermissionEntity)
        .insert({ roleId: role.id, permissionId: p.id });
      if (p.code.endsWith(':read'))
        await c.dataSource
          .getRepository(RolePermissionEntity)
          .insert({ roleId: read.id, permissionId: p.id });
    }
    for (const resourceCode of [
      'customer',
      'contact',
      'lead',
      'opportunity',
      'activity',
      'task',
      'quote',
      'contract',
      'payment',
      'delivery',
      'ticket',
      'success',
    ])
      for (const action of [
        'read',
        'create',
        'update',
        'accept',
        'assign',
        'execute',
        'record',
        'reverse',
        'close',
        'feedback',
        'share',
      ])
        await c.dataSource.getRepository(RoleDataScopeEntity).save({
          roleId: role.id,
          resourceCode,
          action,
          scopeType: 'ALL',
          includeDescendants: false,
        });
    for (const resourceCode of ['customer', 'contract', 'delivery'])
      await c.dataSource.getRepository(RoleDataScopeEntity).save({
        roleId: read.id,
        resourceCode,
        action: 'read',
        scopeType: 'ALL',
        includeDescendants: false,
      });
    for (const who of ['owner', 'reviewer', 'outsider', 'reader', 'disabled']) {
      const department = await c.dataSource
        .getRepository(DepartmentEntity)
        .save({ name: '测试部门' + who, code: 'M6_' + who, type: 'DEPARTMENT', status: 'ACTIVE' });
      departments[who] = department.id;
      const user = await createTestUser(c, who + '@closeout.test', 'Closeout-Isolated-123!', who);
      ids[who] = user.id;
      await c.dataSource
        .getRepository(UserEntity)
        .update(user.id, { primaryDepartmentId: department.id });
      const assigned =
        who === 'outsider'
          ? (await c.dataSource.getRepository(RoleEntity).findOneByOrFail({ code: 'SALES' })).id
          : who === 'reader'
            ? read.id
            : role.id;
      await c.dataSource
        .getRepository(UserRoleEntity)
        .insert({ userId: user.id, roleId: assigned });
      tokens[who] = (
        await request(c.app.getHttpServer())
          .post('/api/v1/auth/login')
          .send({ email: user.email, password: 'Closeout-Isolated-123!' })
          .expect(200)
      ).body.data.accessToken;
    }
    await c.dataSource.getRepository(UserEntity).update(ids.disabled, { status: 'DISABLED' });
    customer = (await api('owner', 'post', 'customers', { name: '全链路测试客户' }).expect(201))
      .body.data.id;
    contract = (
      await api('owner', 'post', 'contracts', {
        name: '全链路真实合同',
        customerId: customer,
        amount: '120.00',
        signDate: '2026-01-01',
        archiveReference: 'ISOLATED-TEST',
      }).expect(201)
    ).body.data.id;
    await api('owner', 'post', `contracts/${contract}/status`, {
      status: 'SIGNED',
      signedConfirmed: true,
    }).expect(201);
    template = (
      await api('owner', 'post', 'approvals/templates', {
        name: '合同变更测试审批',
        description: '隔离库',
        businessType: 'contract_amendment',
        nodes: [
          { name: '变更审核', approverType: 'USER', approverIds: [ids.reviewer], rule: 'ALL' },
        ],
      }).expect(201)
    ).body.data.id;
    await api('owner', 'post', `approvals/templates/${template}/publish`).expect(201);
    project = (
      await api('owner', 'post', 'delivery/projects', {
        name: '跨部门交付',
        contractId: contract,
        startDate: '2026-01-01',
        dueDate: '2026-12-31',
      }).expect(201)
    ).body.data.id;
  });
  afterAll(async () => {
    if (c) await closeTestApp(c);
  });
  it('persists draft snapshot/diff, enforces whitelist, scope and version before approval', async () => {
    const row = await createAmendment();
    expect(row.originalSnapshot.amount).toBe('120.00');
    expect(row.differences[0].field).toBe('description');
    await api('outsider', 'get', `contracts/${contract}/amendments`).expect(404);
    await api('reader', 'post', `contracts/${contract}/amendments`, {
      expectedVersion: 1,
      reason: '只读用户',
      proposed: { description: '不允许' },
    }).expect(403);
    await api('owner', 'post', `contracts/${contract}/amendments`, {
      expectedVersion: 1,
      reason: '修改关联',
      proposed: { ownerId: ids.reviewer },
    }).expect(400);
    await api('owner', 'post', `contracts/amendments/${row.id}/apply`, {
      expectedVersion: row.version,
    }).expect(409);
    await api('owner', 'patch', `contracts/${contract}/amendments/${row.id}`, {
      expectedVersion: 99,
      reason: '旧版本',
      proposed: { description: '旧版本内容' },
    }).expect(409);
    const updated = (
      await api('owner', 'patch', `contracts/${contract}/amendments/${row.id}`, {
        expectedVersion: 1,
        reason: '更新草稿',
        proposed: { description: '新版本内容' },
      }).expect(200)
    ).body.data;
    expect(updated.version).toBe(2);
    await api('owner', 'post', `contracts/${contract}/amendments`, {
      expectedVersion: 1,
      reason: '不能清除签署凭证',
      proposed: { signDate: null },
    }).expect(400);
    await api('owner', 'post', `contracts/${contract}/amendments`, {
      expectedVersion: 1,
      reason: '不能清除档案凭证',
      proposed: { archiveReference: '' },
    }).expect(400);
    await api('reader', 'post', `contracts/amendments/${row.id}/apply`, {
      expectedVersion: 2,
    }).expect(403);
    const instance = await submit(updated);
    expect(instance.status).toBe('PENDING');
    await api('owner', 'patch', `contracts/${contract}/amendments/${row.id}`, {
      expectedVersion: 2,
      reason: '审批中更新',
      proposed: { description: '不允许' },
    }).expect(409);
    await decide(instance.id, 'reject');
    const rejected = (
      await api('owner', 'get', `contracts/${contract}/amendments`).expect(200)
    ).body.data.items.find((r: any) => r.id === row.id);
    expect(rejected.approvalStatus).toBe('REJECTED');
    await api('owner', 'post', `contracts/amendments/${row.id}/apply`, {
      expectedVersion: 2,
    }).expect(409);
  });
  it('withdraws, resubmits, approves and applies once under concurrent repeated requests', async () => {
    let row = await createAmendment({ description: '通过后正式生效' });
    const first = await submit(row);
    await api('owner', 'post', `approvals/${first.id}/withdraw`, {
      opinion: '补充材料后重新提交',
    }).expect(201);
    row = (
      await api('owner', 'get', `contracts/${contract}/amendments`).expect(200)
    ).body.data.items.find((r: any) => r.id === row.id);
    expect(row.approvalStatus).toBe('WITHDRAWN');
    const second = await submit(row);
    await decide(second.id);
    const result = await Promise.all(
      [1, 2].map(() =>
        api('owner', 'post', `contracts/amendments/${row.id}/apply`, {
          expectedVersion: row.version,
        }),
      ),
    );
    expect(result.map((r) => r.status)).toEqual([201, 201]);
    expect(
      (await c.dataSource.getRepository(ContractEntity).findOneByOrFail({ id: contract })).version,
    ).toBe(2);
    expect(
      await c.dataSource
        .getRepository(ContractRevisionEntity)
        .countBy({ contractId: contract, version: 2 }),
    ).toBe(1);
    await api('owner', 'patch', 'contracts/' + contract, {
      expectedVersion: 2,
      description: '绕过审批',
    }).expect(409);
  });
  it('rejects stale competing approved amendments without overwriting current content', async () => {
    const a = await createAmendment({ description: '竞争申请A' }),
      b = await createAmendment({ description: '竞争申请B' });
    await decide((await submit(a)).id);
    await decide((await submit(b)).id);
    const results = await Promise.all(
      [a, b].map((r) =>
        api('owner', 'post', `contracts/amendments/${r.id}/apply`, { expectedVersion: r.version }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(
      (await c.dataSource.getRepository(ContractEntity).findOneByOrFail({ id: contract })).version,
    ).toBe(3);
  });
  it('preserves financial allocation and real receipt constraints on approved amendments', async () => {
    plan = (
      await api('owner', 'post', 'payments/plans', {
        contractId: contract,
        name: '真实应收计划',
        amount: '100.00',
        dueDate: '2026-01-01',
      }).expect(201)
    ).body.data.id;
    const body = {
      planId: plan,
      amount: '40.00',
      receivedAt: '2026-01-02T00:00:00Z',
      reference: 'REAL-ISOLATED-RECEIPT',
      idempotencyKey: randomUUID(),
    };
    receipt = (await api('owner', 'post', 'payments/receipts', body).expect(201)).body.data.id;
    expect((await api('owner', 'post', 'payments/receipts', body).expect(201)).body.data.id).toBe(
      receipt,
    );
    const row = await createAmendment({ amount: '90.00' });
    await decide((await submit(row)).id);
    await api('owner', 'post', `contracts/amendments/${row.id}/apply`, {
      expectedVersion: row.version,
    }).expect(409);
  });
  it('reassigns across authorized departments, retains history and notices, rejects disabled and stale targets', async () => {
    const dto = {
      expectedVersion: 1,
      ownerId: ids.reviewer,
      departmentId: departments.reviewer,
      reason: '跨部门交接给实施团队',
    };
    await api('reader', 'post', `delivery/projects/${project}/reassign`, dto).expect(403);
    await api('outsider', 'post', `delivery/projects/${project}/reassign`, dto).expect(403);
    await api('reader', 'post', `delivery/projects/${project}/state`, {
      expectedVersion: 1,
      status: 'ACTIVE',
      reason: '只读越权',
    }).expect(403);
    await api('owner', 'post', `delivery/projects/${project}/reassign`, {
      ...dto,
      ownerId: ids.disabled,
      departmentId: departments.disabled,
    }).expect(400);
    await api('owner', 'post', `delivery/projects/${project}/reassign`, {
      ...dto,
      departmentId: departments.owner,
    }).expect(400);
    const results = await Promise.all(
      [1, 2].map(() => api('owner', 'post', `delivery/projects/${project}/reassign`, dto)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const history = (
      await api('owner', 'get', `delivery/projects/${project}/handovers`).expect(200)
    ).body.data.items;
    expect(history).toHaveLength(1);
    expect(history[0].previousOwner.ownerId).toBe(ids.owner);
    expect(history[0].nextOwner.departmentId).toBe(departments.reviewer);
    expect(history[0].notifications.length).toBeGreaterThanOrEqual(2);
    expect(
      await c.dataSource
        .getRepository(NotificationEntity)
        .countBy({ eventKey: `delivery:handover:${project}:2` }),
    ).toBe(2);
  });
  it('aggregates exact SQL totals without join multiplication, filters period, owner and department with scope intersection', async () => {
    const overview = (
      await api('owner', 'get', 'business-overview?start=2026-01-01&end=2026-12-31').expect(200)
    ).body.data;
    expect(overview.sections.contract.current.count).toBe(1);
    expect(overview.sections.contract.current.amounts).toEqual([
      { currency: 'CNY', amount: '120.00' },
    ]);
    expect(overview.sections.receipt.current.amounts).toEqual([
      { currency: 'CNY', amount: '40.00' },
    ]);
    expect(overview.sections.payment.current.balances[0].outstanding).toBe('60.00');
    const sql = await c.dataSource.query(
      'SELECT SUM(amount) amount FROM payment_receipt WHERE reversed_at IS NULL',
    );
    expect(overview.sections.receipt.current.amounts[0].amount).toBe(sql[0].amount);
    const filtered = (
      await api(
        'owner',
        'get',
        'business-overview?start=2026-01-01&end=2026-12-31&businessType=delivery&departmentId=' +
          departments.owner,
      ).expect(200)
    ).body.data;
    expect(filtered.sections.delivery.current.count).toBe(0);
    const ownerFiltered = (
      await api(
        'owner',
        'get',
        'business-overview?start=2026-01-01&end=2026-12-31&businessType=delivery&ownerId=' +
          ids.reviewer,
      ).expect(200)
    ).body.data;
    expect(ownerFiltered.sections.delivery.current.count).toBe(1);
    const denied = (
      await api(
        'outsider',
        'get',
        'business-overview?start=2026-01-01&end=2026-12-31&ownerId=' +
          ids.owner +
          '&departmentId=' +
          departments.owner,
      ).expect(200)
    ).body.data;
    expect(denied.sections.contract.current.count).toBe(0);
    const past = (
      await api(
        'owner',
        'get',
        'business-overview?start=2025-01-01&end=2025-01-31&businessType=contract',
      ).expect(200)
    ).body.data;
    expect(past.sections.contract.current.count).toBe(0);
    expect(
      (
        await api(
          'owner',
          'get',
          'business-overview/records/contract?start=2026-01-01&end=2026-12-31',
        ).expect(200)
      ).body.data.items[0].id,
    ).toBe(contract);
    await api('owner', 'get', 'business-overview?start=2026-12-31&end=2026-01-01').expect(400);
  });
  it('links contract/payment/delivery/service/success/renewal with current parent scopes and audit events', async () => {
    const ticket = (
      await api('owner', 'post', 'service/tickets', {
        name: '交付后服务工单',
        description: '真实隔离测试服务',
        customerId: customer,
        contractId: contract,
        deliveryId: project,
        responseDueAt: new Date(Date.now() + 86400000).toISOString(),
        dueAt: new Date(Date.now() + 172800000).toISOString(),
      }).expect(201)
    ).body.data;
    const success = (
      await api('owner', 'post', 'customer-success/plans', {
        name: '客户续约计划',
        customerId: customer,
        contractId: contract,
        ticketId: ticket.id,
        kind: 'RENEWAL',
        health: 'HEALTHY',
        assessment: '来自已关联服务记录的人工评估',
        targetDate: '2027-01-01',
        nextFollowUpAt: new Date(Date.now() + 86400000).toISOString(),
        expectedAmount: '100.00',
        currency: 'CNY',
      }).expect(201)
    ).body.data;
    expect(success.ticketId).toBe(ticket.id);
    const lifecycle = (
      await api('owner', 'get', `business-overview/customers/${customer}/lifecycle`).expect(200)
    ).body.data;
    expect(lifecycle.sections.contract.items[0].id).toBe(contract);
    const page = (
      await api(
        'owner',
        'get',
        `business-overview/customers/${customer}/records/contract?page=1&pageSize=1`,
      ).expect(200)
    ).body.data;
    expect(page.total).toBe(1);
    expect(page.items[0].id).toBe(contract);
    await api('outsider', 'get', `business-overview/customers/${customer}/records/contract`).expect(
      404,
    );
    expect(lifecycle.sections.receipt.items[0].id).toBe(receipt);
    expect(lifecycle.sections.delivery.items[0].id).toBe(project);
    expect(lifecycle.sections.ticket.items[0].deliveryId).toBe(project);
    expect(lifecycle.sections.success.items[0].contractId).toBe(contract);
    expect(lifecycle.events.some((e: any) => e.action === 'contract_amendment.applied')).toBe(true);
    await api('outsider', 'get', `business-overview/customers/${customer}/lifecycle`).expect(404);
    const foreign = (await api('owner', 'post', 'customers', { name: '另一客户' }).expect(201)).body
      .data;
    await api('owner', 'post', 'customer-success/plans', {
      name: '错误关系计划',
      customerId: foreign,
      contractId: contract,
      ticketId: ticket.id,
      kind: 'RENEWAL',
      health: 'WATCH',
      assessment: '不能跨客户关联',
      targetDate: '2027-01-01',
      nextFollowUpAt: new Date().toISOString(),
      expectedAmount: '1.00',
      currency: 'CNY',
    }).expect(400);
  });
  it('preserves lead conversion, quote revision and contract origin without duplicate conversion or quote contracts', async () => {
    const lead = (
      await api('owner', 'post', 'leads', {
        name: '首次咨询',
        companyName: '完整链路来源公司',
        contactName: '来源联系人',
        status: 'NEW',
        source: '活动报名',
        qualification: '已确认真实需求',
      }).expect(201)
    ).body.data;
    await api('owner', 'patch', 'leads/' + lead.id, { status: 'FOLLOWING' }).expect(200);
    await api('owner', 'patch', 'leads/' + lead.id, {
      status: 'QUALIFIED',
      qualification: '完成资格判断',
    }).expect(200);
    const converted = (
      await api('owner', 'post', `leads/${lead.id}/convert`, {
        createOpportunity: true,
        opportunityName: '来源商机',
      }).expect(201)
    ).body.data;
    await api('owner', 'post', `leads/${lead.id}/convert`, { createOpportunity: true }).expect(409);
    const quote = (
      await api('owner', 'post', 'quotes', {
        name: '来源商机报价',
        customerId: converted.customer.id,
        opportunityId: converted.opportunity.id,
        validUntil: '2099-12-31',
        items: [{ name: '服务', quantity: '1', unitPrice: '12.30' }],
      }).expect(201)
    ).body.data;
    const body = { name: '报价关联合同', customerId: converted.customer.id, quoteId: quote.id };
    const linked = (await api('owner', 'post', 'contracts', body).expect(201)).body.data;
    expect(linked.opportunityId).toBe(converted.opportunity.id);
    expect(linked.quoteRevisionId).toBeTruthy();
    await api('owner', 'post', 'contracts', body).expect(409);
    const trace = (
      await api(
        'owner',
        'get',
        `business-overview/customers/${converted.customer.id}/lifecycle`,
      ).expect(200)
    ).body.data;
    expect(trace.sections.lead.items[0].source).toBe('活动报名');
    expect(trace.sections.opportunity.items[0].sourceLeadId).toBe(lead.id);
    expect(trace.sections.quote.items[0].opportunityId).toBe(converted.opportunity.id);
    expect(trace.sections.contract.items[0].quoteId).toBe(quote.id);
  });
  it('uses latest authorized customer health assessments and guards invalid delivery teams', async () => {
    for (const health of ['WATCH', 'AT_RISK'])
      await api('owner', 'post', 'customer-success/plans', {
        name: '额外人工健康评估' + health,
        customerId: customer,
        contractId: contract,
        kind: 'RETENTION',
        health,
        assessment: '人工记录当前客户服务情况',
        targetDate: '2027-01-01',
        nextFollowUpAt: new Date(Date.now() + 86400000).toISOString(),
        expectedAmount: '0.00',
        currency: 'CNY',
      }).expect(201);
    const summary = (
      await api(
        'owner',
        'get',
        'business-overview?start=2026-01-01&end=2026-12-31&businessType=success',
      ).expect(200)
    ).body.data.sections.success.current;
    expect(summary.health.reduce((sum: number, r: any) => sum + Number(r.count), 0)).toBe(1);
    expect(summary.health[0].health).toBe('AT_RISK');
    await api('owner', 'post', `delivery/projects/${project}/reassign`, {
      expectedVersion: 2,
      ownerId: ids.owner,
      departmentId: departments.owner,
      teamId: departments.reviewer,
      reason: '非法团队不能改派',
    }).expect(400);
  });
});
