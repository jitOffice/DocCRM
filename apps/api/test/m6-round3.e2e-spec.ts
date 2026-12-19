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
import { DepartmentMemberEntity } from '../src/database/entities/department-member.entity';
import { SuccessPlanEntity } from '../src/operations/success-plan.entity';
import { SuccessPlanService } from '../src/operations/success-plan.service';
import { DeliveryProjectEntity } from '../src/operations/delivery.entity';
import { ServiceTicketEntity } from '../src/operations/ticket.entity';
import { PaymentPlanEntity } from '../src/finance/entities/payment_plan.entity';
import { PaymentReceiptEntity } from '../src/finance/entities/payment_receipt.entity';
import { OperationLogEntity } from '../src/database/entities/operation-log.entity';
import { ContractEntity } from '../src/finance/entities/contract.entity';
describe('M6 round 3 / R02-R04 and R06-R09 real isolated business regression', () => {
  jest.setTimeout(120000);
  let c: TestContext,
    customer: string,
    foreign: string,
    a: string,
    b: string,
    project: string,
    roleId: string,
    dept: string;
  const ids: Record<string, string> = {},
    tokens: Record<string, string> = {};
  const api = (who: string, method: 'get' | 'post' | 'patch', path: string, body?: object) =>
    request(c.app.getHttpServer())
      [method]('/api/v1/' + path)
      .auth(tokens[who], { type: 'bearer' })
      .send(body);
  const post = async (path: string, body: object) =>
    (await api('owner', 'post', path, body).expect(201)).body.data;
  const contract = async (q: object = {}, signed = false) => {
    const row = await post('contracts', {
      name: '修复测试合同' + randomUUID(),
      customerId: customer,
      amount: '1000.00',
      signDate: '2026-01-01',
      archiveReference: 'ROUND3-TEST',
      ...q,
    });
    if (signed)
      await post('contracts/' + row.id + '/status', { status: 'SIGNED', signedConfirmed: true });
    return row;
  };
  const plan = async (q: object = {}) =>
    post('customer-success/plans', {
      name: '客户成功修复计划',
      customerId: customer,
      kind: 'RETENTION',
      health: 'WATCH',
      assessment: '隔离库真实人工评估记录',
      targetDate: '2099-01-01',
      nextFollowUpAt: '2099-01-01T00:00:00Z',
      expectedAmount: '1.00',
      currency: 'CNY',
      ...q,
    });
  const ticket = async (q: object = {}) =>
    post('service/tickets', {
      name: '修复测试工单',
      description: '隔离数据库中的真实工单',
      customerId: customer,
      contractId: a,
      deliveryId: project,
      responseDueAt: '2099-01-01T00:00:00Z',
      dueAt: '2099-01-02T00:00:00Z',
      ...q,
    });
  const state = (p: any, status: string, extra: object = {}) =>
    api('owner', 'post', `customer-success/plans/${p.id}/state`, {
      expectedVersion: p.version,
      status,
      confirmed: true,
      reason: '核查真实状态',
      ...extra,
    });
  beforeAll(async () => {
    c = await createTestApp();
    await c.rbacSeed.seedDefaults();
    await seedCrm(c.dataSource);
    await seedFinance(c.dataSource);
    const role = await c.dataSource
      .getRepository(RoleEntity)
      .save({ code: 'ROUND3_ALL', name: '第三轮隔离授权', status: 'ACTIVE', isSystem: false });
    roleId = role.id;
    const reader = await c.dataSource
      .getRepository(RoleEntity)
      .save({ code: 'ROUND3_READ', name: '第三轮只读', status: 'ACTIVE', isSystem: false });
    for (const p of await c.dataSource.getRepository(PermissionEntity).find()) {
      await c.dataSource
        .getRepository(RolePermissionEntity)
        .insert({ roleId: role.id, permissionId: p.id });
      if (p.code.endsWith(':read'))
        await c.dataSource
          .getRepository(RolePermissionEntity)
          .insert({ roleId: reader.id, permissionId: p.id });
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
    for (const resourceCode of [
      'customer',
      'contract',
      'delivery',
      'ticket',
      'success',
      'activity',
    ])
      await c.dataSource.getRepository(RoleDataScopeEntity).save({
        roleId: reader.id,
        resourceCode,
        action: 'read',
        scopeType: 'ALL',
        includeDescendants: false,
      });
    const department = await c.dataSource
      .getRepository(DepartmentEntity)
      .save({ name: '第三轮部门', code: 'ROUND3_DEPT', type: 'DEPARTMENT', status: 'ACTIVE' });
    dept = department.id;
    for (const who of ['owner', 'reviewer', 'outsider', 'reader']) {
      const u = await createTestUser(c, who + '@round3.test', 'Round3-Isolated-123!', who);
      ids[who] = u.id;
      await c.dataSource.getRepository(UserEntity).update(u.id, { primaryDepartmentId: dept });
      const r =
        who === 'outsider'
          ? (await c.dataSource.getRepository(RoleEntity).findOneByOrFail({ code: 'SALES' })).id
          : who === 'reader'
            ? reader.id
            : role.id;
      await c.dataSource.getRepository(UserRoleEntity).insert({ userId: u.id, roleId: r });
      tokens[who] = (
        await request(c.app.getHttpServer())
          .post('/api/v1/auth/login')
          .send({ email: u.email, password: 'Round3-Isolated-123!' })
          .expect(200)
      ).body.data.accessToken;
    }
    customer = (await post('customers', { name: '第三轮客户' })).id;
    foreign = (await post('customers', { name: '其他客户' })).id;
    a = (await contract({}, true)).id;
    b = (await contract({}, true)).id;
    project = (
      await post('delivery/projects', {
        name: '第三轮关联交付',
        contractId: a,
        startDate: '2026-01-01',
        dueDate: '2099-01-01',
      })
    ).id;
  });
  afterAll(async () => {
    if (c) await closeTestApp(c);
  });
  it('R02: POST and PATCH reject reuse, preserve own quote and allow a matching unused quote', async () => {
    const makeQuote = (price: string, currency = 'CNY') =>
      post('quotes', {
        name: '第三轮报价',
        customerId: customer,
        currency,
        validUntil: '2099-01-01',
        items: [{ name: '服务', quantity: '1', unitPrice: price }],
      });
    const q = await makeQuote('10.00'),
      unused = await makeQuote('10.00'),
      wrong = await makeQuote('11.00'),
      usd = await makeQuote('10.00', 'USD');
    const first = await contract({ amount: '10.00', quoteId: q.id });
    await api('owner', 'post', 'contracts', {
      name: '重复合同',
      customerId: customer,
      quoteId: q.id,
    }).expect(409);
    const second = await contract({ amount: '10.00' });
    await api('owner', 'patch', 'contracts/' + second.id, {
      expectedVersion: 1,
      quoteId: q.id,
    }).expect(409);
    await api('owner', 'patch', 'contracts/' + second.id, {
      expectedVersion: 1,
      quoteId: wrong.id,
    }).expect(400);
    await api('owner', 'patch', 'contracts/' + second.id, {
      expectedVersion: 1,
      quoteId: usd.id,
    }).expect(400);
    await api('owner', 'patch', 'contracts/' + second.id, {
      expectedVersion: 1,
      quoteId: unused.id,
    }).expect(200);
    await api('owner', 'patch', 'contracts/' + first.id, {
      expectedVersion: 1,
      quoteId: q.id,
      name: '保留自身报价',
    }).expect(200);
    await api('owner', 'patch', 'contracts/' + second.id, {
      expectedVersion: 2,
      quoteId: q.id,
    }).expect(409);
    const legacy = await contract({ amount: '10.00' });
    await c.dataSource
      .getRepository(ContractEntity)
      .update(legacy.id, { quoteId: q.id, quoteRevisionId: first.quoteRevisionId });
    await api('owner', 'post', `contracts/${legacy.id}/status`, {
      status: 'SIGNED',
      signedConfirmed: true,
    }).expect(409);
    await api('owner', 'post', 'approvals/submit', {
      businessType: 'contract',
      businessId: legacy.id,
      expectedVersion: 1,
      templateId: randomUUID(),
    }).expect(409);
  });
  it('R02: concurrent drafts can bind one quote only once', async () => {
    const q = await post('quotes', {
      name: '并发报价',
      customerId: customer,
      validUntil: '2099-01-01',
      items: [{ name: '服务', quantity: '1', unitPrice: '15.00' }],
    });
    const one = await contract({ amount: '15.00' }),
      two = await contract({ amount: '15.00' });
    const responses = await Promise.all(
      [one, two].map((row) =>
        api('owner', 'patch', 'contracts/' + row.id, { expectedVersion: 1, quoteId: q.id }),
      ),
    );
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await c.dataSource.getRepository(ContractEntity).countBy({ quoteId: q.id })).toBe(1);
  });
  it('R03: intention drafts may omit origin, but cannot execute or become first-sale renewals; drafts can add origin', async () => {
    const p = await plan({ kind: 'RENEWAL' });
    await api('owner', 'post', `customer-success/plans/${p.id}/task`, {
      expectedVersion: 1,
      confirmed: true,
      reason: '不能无原合同执行',
    }).expect(400);
    await state(p, 'IN_PROGRESS').expect(400);
    const updated = (
      await api('owner', 'patch', 'customer-success/plans/' + p.id, {
        expectedVersion: 1,
        contractId: a,
        reason: '补充原合同',
      }).expect(200)
    ).body.data;
    expect(updated.contractId).toBe(a);
    const active = await state(updated, 'IN_PROGRESS').expect(201);
    expect(active.body.data.status).toBe('IN_PROGRESS');
    const issues = (
      await api('owner', 'get', `customer-success/plans/${p.id}/link-issues`).expect(200)
    ).body.data;
    expect(issues.issues).toEqual([]);
  });
  it('R03: missing/foreign origins and foreign or identical outcome contracts cannot pass APIs', async () => {
    await api('owner', 'post', 'customer-success/plans', {
      name: '错误原合同',
      customerId: customer,
      contractId: randomUUID(),
      kind: 'RENEWAL',
      health: 'WATCH',
      assessment: '有效依据',
      targetDate: '2099-01-01',
      nextFollowUpAt: '2099-01-01T00:00:00Z',
      expectedAmount: '1.00',
      currency: 'CNY',
    }).expect(404);
    const foreignContract = await contract({ customerId: foreign }, true);
    await api('owner', 'post', 'customer-success/plans', {
      name: '外客户原合同',
      customerId: customer,
      contractId: foreignContract.id,
      kind: 'RENEWAL',
      health: 'WATCH',
      assessment: '有效依据',
      targetDate: '2099-01-01',
      nextFollowUpAt: '2099-01-01T00:00:00Z',
      expectedAmount: '1.00',
      currency: 'CNY',
    }).expect(400);
    const p = await plan({ kind: 'RENEWAL', contractId: a });
    await c.dataSource.getRepository(SuccessPlanEntity).update(p.id, { status: 'IN_PROGRESS' });
    await state(p, 'WON', { outcomeContractId: a }).expect(400);
    await state(p, 'WON', { outcomeContractId: foreignContract.id }).expect(400);
    const renewalOutcome = await contract({}, true);
    const won = await state(p, 'WON', { outcomeContractId: renewalOutcome.id }).expect(201);
    expect(won.body.data.outcomeContractId).toBe(renewalOutcome.id);
    const noOrigin = await plan({ kind: 'RENEWAL' });
    await c.dataSource
      .getRepository(SuccessPlanEntity)
      .update(noOrigin.id, { status: 'IN_PROGRESS' });
    await state(noOrigin, 'WON', { outcomeContractId: b }).expect(400);
  });
  it('R03: ordinary plans still work; outcome contract belongs to exactly one plan', async () => {
    const p = await plan({ kind: 'UPSELL', contractId: a });
    const active = (await state(p, 'IN_PROGRESS').expect(201)).body.data;
    await state(active, 'WON', { outcomeContractId: b }).expect(201);
    const second = await plan({ kind: 'UPSELL', contractId: a });
    const active2 = (await state(second, 'IN_PROGRESS').expect(201)).body.data;
    const reuse = await state(active2, 'WON', { outcomeContractId: b }).expect(409);
    expect(reuse.body.message).toContain('已归属其他客户成功计划');
  });
  it('R04: every referencing plan freezes ticket contract/delivery; customer cannot be edited', async () => {
    const t = await ticket();
    await plan({ contractId: a, ticketId: t.id });
    await plan({ contractId: a, ticketId: t.id });
    for (const change of [{ contractId: b, deliveryId: null }, { deliveryId: null }])
      await api('owner', 'patch', 'service/tickets/' + t.id, {
        expectedVersion: 1,
        reason: '不能破坏已引用关系',
        ...change,
      }).expect(409);
    await api('owner', 'patch', 'service/tickets/' + t.id, {
      expectedVersion: 1,
      reason: '不能修改工单客户',
      customerId: foreign,
    }).expect(400);
    expect(
      (await c.dataSource.getRepository(ServiceTicketEntity).findOneByOrFail({ id: t.id }))
        .contractId,
    ).toBe(a);
  });
  it('R04: legacy inconsistencies are detected and repaired under ticket/plan permissions with full before/after audit', async () => {
    const t = await ticket({ contractId: b, deliveryId: null });
    const p = await plan({ contractId: b, ticketId: t.id });
    await c.dataSource.getRepository(SuccessPlanEntity).update(p.id, { contractId: a });
    const path = `customer-success/plans/${p.id}`;
    expect(
      (await api('owner', 'get', path + '/link-issues').expect(200)).body.data.issues.join(' '),
    ).toContain('不一致');
    await api('reader', 'post', path + '/repair-links', {
      expectedVersion: 1,
      reason: '只读拒绝',
    }).expect(403);
    const fixed = (
      await api('owner', 'post', path + '/repair-links', {
        expectedVersion: 1,
        reason: '根据当前真实工单修复历史关联',
      }).expect(201)
    ).body.data;
    expect(fixed.contractId).toBe(b);
    const log = await c.dataSource
      .getRepository(OperationLogEntity)
      .findOneByOrFail({ resourceId: p.id, action: 'success.links_repaired' });
    expect(log.metadata?.before).toMatchObject({
      customerId: customer,
      contractId: a,
      ticketId: t.id,
    });
    expect(log.metadata?.after).toMatchObject({
      customerId: customer,
      contractId: b,
      ticketId: t.id,
    });
    expect(log.metadata?.ticket).toMatchObject({
      customerId: customer,
      contractId: b,
      deliveryId: null,
    });
    const legacy = await plan({ contractId: b, ticketId: t.id });
    await c.dataSource.getRepository(SuccessPlanEntity).update(legacy.id, { contractId: a });
    await api('owner', 'patch', 'customer-success/plans/' + legacy.id, {
      expectedVersion: 1,
      contractId: b,
      reason: '正常编辑先应用新字段再校验',
    }).expect(200);
  });
  it('R04: audit failures roll back repair, and concurrent ticket/plan updates cannot produce inconsistent relations', async () => {
    const t = await ticket({ contractId: b, deliveryId: null });
    const p = await plan({ contractId: b, ticketId: t.id });
    await c.dataSource.getRepository(SuccessPlanEntity).update(p.id, { contractId: a });
    await expect(
      c.app
        .get(SuccessPlanService)
        .repairLinks(p.id, { expectedVersion: 1, reason: ' ' }, ids.owner),
    ).rejects.toThrow();
    const row = await c.dataSource.getRepository(SuccessPlanEntity).findOneByOrFail({ id: p.id });
    expect(row.contractId).toBe(a);
    expect(row.version).toBe(1);
    const race = await ticket();
    const responses = await Promise.all([
      api('owner', 'post', 'customer-success/plans', {
        name: '并发引用计划',
        customerId: customer,
        contractId: a,
        ticketId: race.id,
        kind: 'RETENTION',
        health: 'WATCH',
        assessment: '并发关系依据',
        targetDate: '2099-01-01',
        nextFollowUpAt: '2099-01-01T00:00:00Z',
        expectedAmount: '1.00',
        currency: 'CNY',
      }),
      api('owner', 'patch', 'service/tickets/' + race.id, {
        expectedVersion: 1,
        contractId: b,
        deliveryId: null,
        reason: '并发改绑请求',
      }),
    ]);
    const linked = await c.dataSource
      .getRepository(SuccessPlanEntity)
      .findBy({ ticketId: race.id });
    const current = await c.dataSource
      .getRepository(ServiceTicketEntity)
      .findOneByOrFail({ id: race.id });
    for (const item of linked) expect(item.contractId).toBe(current.contractId);
    expect(
      responses.map((r) => r.status).every((code) => [200, 201, 400, 409].includes(code)),
    ).toBe(true);
  });
  it('R04: unreferenced valid edits retain actual relationship audit and invalid edits roll back', async () => {
    const t = await ticket();
    await api('owner', 'patch', 'service/tickets/' + t.id, {
      expectedVersion: 1,
      contractId: b,
      reason: '交付不属于新合同',
    }).expect(400);
    expect(
      (await c.dataSource.getRepository(ServiceTicketEntity).findOneByOrFail({ id: t.id })).version,
    ).toBe(1);
    await api('owner', 'patch', 'service/tickets/' + t.id, {
      expectedVersion: 1,
      contractId: b,
      deliveryId: null,
      reason: '未引用工单受控改绑',
    }).expect(200);
    const log = await c.dataSource
      .getRepository(OperationLogEntity)
      .findOneByOrFail({ resourceId: t.id, action: 'ticket.edited' });
    expect(log.metadata?.before).toMatchObject({
      customerId: customer,
      contractId: a,
      deliveryId: project,
    });
    expect(log.metadata?.after).toMatchObject({
      customerId: customer,
      contractId: b,
      deliveryId: null,
    });
  });
  it('R06: valid/cancelled/all-cancelled card and drill counts match across periods, owners and departments; lifecycle retains history', async () => {
    const valid = await post('payments/plans', {
        name: '应收有效',
        contractId: a,
        amount: '10.00',
        dueDate: '2025-03-10',
      }),
      cancelled = await post('payments/plans', {
        name: '应收取消',
        contractId: a,
        amount: '10.00',
        dueDate: '2025-03-10',
      });
    await post(`payments/plans/${cancelled.id}/cancel`, { reason: '真实取消测试' });
    for (const row of [valid, cancelled])
      await c.dataSource
        .getRepository(PaymentPlanEntity)
        .update(row.id, { createdAt: new Date('2025-03-01T00:00:00Z') });
    for (const extra of ['', `&ownerId=${ids.owner}`, `&departmentId=${dept}`]) {
      const filter = 'start=2025-03-01&end=2025-03-31' + extra;
      const overview = (
        await api('owner', 'get', 'business-overview?businessType=payment&' + filter).expect(200)
      ).body.data.sections.payment.current;
      const drill = (
        await api('owner', 'get', 'business-overview/records/payment?' + filter).expect(200)
      ).body.data;
      expect(overview.count).toBe(1);
      expect(drill.total).toBe(1);
      expect(drill.items[0].id).toBe(valid.id);
    }
    const otherDept = await c.dataSource.getRepository(DepartmentEntity).save({
      name: '应收其他部门',
      code: 'R3_PAYMENT_OTHER',
      type: 'DEPARTMENT',
      status: 'ACTIVE',
    });
    await c.dataSource
      .getRepository(UserEntity)
      .update(ids.reviewer, { primaryDepartmentId: otherDept.id });
    const other = await post('payments/plans', {
      name: '其他部门应收',
      contractId: a,
      ownerId: ids.reviewer,
      amount: '1.00',
      dueDate: '2025-04-01',
    });
    await c.dataSource
      .getRepository(PaymentPlanEntity)
      .update(other.id, { createdAt: new Date('2025-04-01T00:00:00Z') });
    for (const [departmentId, expected] of [
      [otherDept.id, 1],
      [dept, 0],
    ] as const) {
      const filter = `start=2025-04-01&end=2025-04-30&departmentId=${departmentId}`;
      const stats = (
        await api('owner', 'get', 'business-overview?businessType=payment&' + filter).expect(200)
      ).body.data.sections.payment.current;
      const rows = (
        await api('owner', 'get', 'business-overview/records/payment?' + filter).expect(200)
      ).body.data;
      expect(stats.count).toBe(expected);
      expect(rows.total).toBe(expected);
    }
    const filteredHistory = (
      await api(
        'owner',
        'get',
        `business-overview/records/payment?customerId=${customer}&start=2025-03-01&end=2025-03-31`,
      ).expect(200)
    ).body.data;
    expect(filteredHistory.total).toBe(1);
    expect(filteredHistory.items[0].id).toBe(valid.id);
    const foreignFilter = 'start=2025-03-01&end=2025-03-31&departmentId=' + randomUUID();
    expect(
      (await api('owner', 'get', 'business-overview/records/payment?' + foreignFilter).expect(200))
        .body.data.total,
    ).toBe(0);
    expect(
      (
        await api(
          'owner',
          'get',
          'business-overview/records/payment?start=2024-03-01&end=2024-03-31',
        ).expect(200)
      ).body.data.total,
    ).toBe(0);
    await post(`payments/plans/${valid.id}/cancel`, { reason: '全部取消测试' });
    expect(
      (
        await api(
          'owner',
          'get',
          'business-overview?businessType=payment&start=2025-03-01&end=2025-03-31',
        ).expect(200)
      ).body.data.sections.payment.current.count,
    ).toBe(0);
    expect(
      (
        await api(
          'owner',
          'get',
          'business-overview/records/payment?start=2025-03-01&end=2025-03-31',
        ).expect(200)
      ).body.data.total,
    ).toBe(0);
    expect(
      (
        await api('owner', 'get', `business-overview/customers/${customer}/records/payment`).expect(
          200,
        )
      ).body.data.items.some((r: any) => r.id === cancelled.id),
    ).toBe(true);
  });
  it('R07: merges direct/opportunity/converted-lead follow-ups uniquely, excludes unconverted and unauthorized sources, and pages stably', async () => {
    const op = await post('opportunities', { name: '跟进来源商机', customerId: customer });
    const lead = await post('leads', {
      name: '来源线索',
      companyName: '来源线索公司',
      contactName: '联系人',
    });
    await api('owner', 'patch', 'leads/' + lead.id, { status: 'FOLLOWING' }).expect(200);
    await api('owner', 'patch', 'leads/' + lead.id, {
      status: 'QUALIFIED',
      qualification: '已确认需求',
    }).expect(200);
    await post('leads/' + lead.id + '/convert', { customerId: customer, createOpportunity: false });
    const notConverted = await post('leads', {
      name: '未转换线索',
      companyName: '无关联公司',
      contactName: '联系人',
    });
    const rows = [];
    for (const link of [
      { customerId: customer },
      { opportunityId: op.id },
      { leadId: lead.id },
      { customerId: customer, opportunityId: op.id, leadId: lead.id },
    ])
      rows.push(
        await post('activities', {
          name: '跨模块跟进',
          type: 'CALL',
          content: '真实来源跟进记录',
          occurredAt: '2026-01-01T00:00:00Z',
          ...link,
        }),
      );
    await post('activities', {
      name: '不能混入',
      type: 'CALL',
      content: '未转换线索记录',
      occurredAt: '2026-01-01T00:00:00Z',
      leadId: notConverted.id,
    });
    for (const row of rows)
      await c.dataSource.query('UPDATE activity SET created_at=? WHERE id=?', [
        '2026-01-01 00:00:00',
        row.id,
      ]);
    const path = `business-overview/customers/${customer}/records/activity`;
    const all = (await api('owner', 'get', path + '?pageSize=100').expect(200)).body.data;
    expect(all.total).toBe(4);
    expect(new Set(all.items.map((r: any) => r.id)).size).toBe(4);
    const first = (await api('owner', 'get', path + '?page=1&pageSize=2').expect(200)).body.data,
      second = (await api('owner', 'get', path + '?page=2&pageSize=2').expect(200)).body.data;
    expect(new Set([...first.items, ...second.items].map((r) => r.id)).size).toBe(4);
    const readonly = (
      await api('reader', 'get', `business-overview/customers/${customer}/lifecycle`).expect(200)
    ).body.data;
    expect(readonly.sections.activity.authorized).toBe(true);
    expect(readonly.sections.activity.items).toHaveLength(1);
    expect(readonly.sections.activity.items[0].id).toBe(rows[0].id);
    await api('outsider', 'get', path).expect(404);
  });
  it('R08: searches past user 501, exposes extra department/team membership, and excludes unauthorized recipients', async () => {
    const users = Array.from({ length: 505 }, (_, i) => ({
      id: randomUUID(),
      email: `filler${i}@round3.test`,
      username: `r3filler${i}`,
      passwordHash: 'test-fixture-not-used-for-login',
      displayName: '000前置候选' + i,
      status: 'ACTIVE' as const,
      primaryDepartmentId: dept,
    }));
    await c.dataSource.getRepository(UserEntity).insert(users);
    await c.dataSource
      .getRepository(UserEntity)
      .update(ids.reviewer, { displayName: 'ZZZ合法接收人' });
    const extra = await c.dataSource
        .getRepository(DepartmentEntity)
        .save({ name: '额外部门', code: 'ROUND3_EXTRA', type: 'DEPARTMENT', status: 'ACTIVE' }),
      team = await c.dataSource.getRepository(DepartmentEntity).save({
        name: '额外团队',
        code: 'ROUND3_TEAM',
        type: 'TEAM',
        status: 'ACTIVE',
        parentId: extra.id,
      });
    await c.dataSource.getRepository(DepartmentMemberEntity).insert([
      { departmentId: extra.id, userId: ids.reviewer },
      { departmentId: team.id, userId: ids.reviewer },
    ]);
    const result = (
      await api('owner', 'get', `delivery/projects/${project}/assignees?q=ZZZ&pageSize=1`).expect(
        200,
      )
    ).body.data;
    expect(result.total).toBe(3);
    expect(result.items).toHaveLength(1);
    const all = (
      await api('owner', 'get', `delivery/projects/${project}/assignees?q=ZZZ&pageSize=20`).expect(
        200,
      )
    ).body.data;
    expect(all.items.some((r: any) => r.departmentId === extra.id && r.teamId === team.id)).toBe(
      true,
    );
    const general = (
      await api('owner', 'get', `delivery/projects/${project}/assignees?pageSize=100`).expect(200)
    ).body.data;
    expect(general.items.some((r: any) => r.ownerId === ids.outsider)).toBe(false);
    await api('reader', 'get', `delivery/projects/${project}/assignees`).expect(403);
    const current = await c.dataSource
      .getRepository(DeliveryProjectEntity)
      .findOneByOrFail({ id: project });
    const reassigned = await post(`delivery/projects/${project}/reassign`, {
      ownerId: ids.reviewer,
      departmentId: extra.id,
      teamId: team.id,
      expectedVersion: current.version,
      reason: '真实额外部门与团队授权改派',
    });
    expect(reassigned).toMatchObject({
      ownerId: ids.reviewer,
      departmentId: extra.id,
      teamId: team.id,
    });
  });
  it('R08: delivery and ticket relationship choices filter before paging beyond 100 records', async () => {
    await c.dataSource.getRepository(DeliveryProjectEntity).insert(
      Array.from({ length: 105 }, (_, i) => ({
        id: randomUUID(),
        name: 'R08批量交付' + String(i).padStart(3, '0'),
        contractId: a,
        ownerId: ids.owner,
        departmentId: dept,
        teamId: null,
        status: 'PLANNED',
        version: 1,
        startDate: '2026-01-01',
        dueDate: '2099-01-01',
      })),
    );
    const deliveries = (
      await api(
        'owner',
        'get',
        `delivery/projects?contractId=${a}&q=R08批量&page=6&pageSize=20`,
      ).expect(200)
    ).body.data;
    expect(deliveries.total).toBe(105);
    expect(deliveries.items).toHaveLength(5);
    const list = Array.from({ length: 106 }, (_, i) => ({
      id: randomUUID(),
      ticketCode: 'TKT-' + randomUUID().replaceAll('-', ''),
      name: 'R08工单' + i,
      description: '授权分页测试工单',
      customerId: customer,
      contractId: i === 105 ? a : b,
      deliveryId: null,
      createdBy: ids.owner,
      ownerId: ids.owner,
      departmentId: dept,
      teamId: null,
      status: 'NEW',
      priority: 'MEDIUM',
      version: 1,
      responseDueAt: new Date('2099-01-01'),
      dueAt: new Date('2099-01-02'),
      createdAt: new Date(2020, 0, 1),
      updatedAt: new Date(2020, 0, 1),
    }));
    await c.dataSource.getRepository(ServiceTicketEntity).insert(list);
    const tickets = (
      await api(
        'owner',
        'get',
        `service/tickets?customerId=${customer}&contractId=${a}&q=R08工单&pageSize=20`,
      ).expect(200)
    ).body.data;
    expect(tickets.total).toBe(1);
    expect(tickets.items[0]).toMatchObject({ name: 'R08工单105', contractId: a });
    expect(tickets.items[0].id).toBe(
      (
        await c.dataSource
          .getRepository(ServiceTicketEntity)
          .findOneByOrFail({ name: 'R08工单105' })
      ).id,
    );
    const many = (
      await api(
        'owner',
        'get',
        `service/tickets?customerId=${customer}&contractId=${b}&q=R08工单&page=6&pageSize=20`,
      ).expect(200)
    ).body.data;
    expect(many.total).toBe(105);
    expect(many.items).toHaveLength(5);
  });
  it('R09: authoritative receipt targets work across pages and old reversals; missing plans and revoked permissions expose no invalid target', async () => {
    const ledger = await post('payments/plans', {
      name: '回款事件应收',
      contractId: a,
      amount: '500.00',
      dueDate: '2026-01-01',
    });
    const receipts = Array.from({ length: 221 }, (_, i) => ({
      id: randomUUID(),
      receiptCode: 'RCV-' + randomUUID().replaceAll('-', ''),
      planId: ledger.id,
      contractId: a,
      name: '回款事件' + i,
      amount: '1.00',
      currency: 'CNY',
      receivedAt: new Date('2026-01-02'),
      reference: 'R3-' + randomUUID(),
      idempotencyKey: randomUUID(),
      actorId: ids.owner,
      ownerId: ids.owner,
      departmentId: dept,
      teamId: null,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)),
    }));
    await c.dataSource.getRepository(PaymentReceiptEntity).insert(receipts);
    await c.dataSource
      .getRepository(PaymentPlanEntity)
      .update(ledger.id, { receivedAmount: '221.00', status: 'PARTIAL' });
    for (const i of [0, 110, 220])
      await c.dataSource.getRepository(OperationLogEntity).save({
        userId: ids.owner,
        action: 'crm.payment.recorded',
        resourceType: 'payment',
        resourceId: receipts[i].id,
        result: 'SUCCESS',
        summary: '真实回款事件测试',
      });
    await post(`payments/receipts/${receipts[0].id}/reverse`, { reason: '旧回款冲销追溯' });
    const url = `business-overview/customers/${customer}/lifecycle`;
    const trace = (await api('owner', 'get', url).expect(200)).body.data;
    for (const i of [0, 110, 220]) {
      const event = trace.events.find((e: any) => e.resourceId === receipts[i].id);
      expect(event.target).toMatchObject({
        businessType: 'receipt',
        recordId: ledger.id,
        receiptId: receipts[i].id,
        planId: ledger.id,
      });
    }
    expect(
      trace.events.some(
        (e: any) => e.action === 'crm.payment.reversed' && e.target.receiptId === receipts[0].id,
      ),
    ).toBe(true);
    for (const page of [1, 2, 3])
      expect(
        (
          await api(
            'owner',
            'get',
            `business-overview/customers/${customer}/records/receipt?page=${page}&pageSize=100`,
          ).expect(200)
        ).body.data.items.length,
      ).toBeGreaterThan(0);
    await api('owner', 'get', 'payments/plans/' + ledger.id).expect(200);
    await c.dataSource
      .getRepository(PaymentPlanEntity)
      .update(ledger.id, { deletedAt: new Date() });
    expect(
      (await api('owner', 'get', url).expect(200)).body.data.events.some(
        (e: any) => e.target?.planId === ledger.id,
      ),
    ).toBe(false);
    await c.dataSource.getRepository(PaymentPlanEntity).update(ledger.id, { deletedAt: null });
    const permission = await c.dataSource
      .getRepository(PermissionEntity)
      .findOneByOrFail({ code: 'crm:payment:read' });
    await c.dataSource
      .getRepository(RolePermissionEntity)
      .delete({ roleId, permissionId: permission.id });
    try {
      const denied = (await api('owner', 'get', url).expect(200)).body.data;
      expect(denied.sections.receipt.authorized).toBe(false);
      expect(denied.events.some((e: any) => e.target?.receiptId)).toBe(false);
      await api('owner', 'get', 'payments/plans/' + ledger.id).expect(403);
    } finally {
      await c.dataSource
        .getRepository(RolePermissionEntity)
        .insert({ roleId, permissionId: permission.id });
    }
  });
});
