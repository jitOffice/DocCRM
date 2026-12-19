import request from 'supertest';
import { createTestApp, createTestUser, closeTestApp, type TestContext } from './test-app';
import { seedCrm } from '../src/database/seeds/seed-crm';
import { seedFinance } from '../src/database/seeds/seed-finance';
import { RoleEntity } from '../src/database/entities/role.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { CustomerEntity } from '../src/crm/entities/customer.entity';
import { TaskEntity } from '../src/crm/entities/task.entity';
import { OpportunityEntity } from '../src/crm/entities/opportunity.entity';
import { SuccessPlanEntity } from '../src/operations/success-plan.entity';
import { SuccessPlanService } from '../src/operations/success-plan.service';
describe('M6 real customer success, renewal, human-confirmed task/opportunity and actual contract outcome', () => {
  let c: TestContext;
  const tokens: Record<string, string> = {},
    ids: Record<string, string> = {};
  let customerId: string, planId: string, opportunityId: string;
  const password = 'Success-Synthetic-2026!';
  const http = () => request(c.app.getHttpServer());
  const auth = (name = 'owner') => ({ Authorization: 'Bearer ' + tokens[name] });
  const path = '/api/v1/customer-success/plans';
  const get = async () =>
    (
      await http()
        .get(path + '/' + planId)
        .set(auth())
        .expect(200)
    ).body.data;
  const dto = () => ({
    name: '虚构客户续约计划',
    customerId,
    kind: 'UPSELL',
    health: 'WATCH',
    assessment: '基于虚构客户访谈的人工评估，待补充续约材料',
    targetDate: '2099-01-01',
    nextFollowUpAt: new Date(Date.now() + 86400000).toISOString(),
    expectedAmount: '0.10',
    currency: 'CNY',
  });
  beforeAll(async () => {
    c = await createTestApp();
    await c.rbacSeed.seedDefaults();
    await seedCrm(c.dataSource);
    await seedFinance(c.dataSource);
    for (const name of ['owner', 'other', 'finance', 'admin']) {
      const user = await createTestUser(c, name + '@success.test', password);
      ids[name] = user.id;
      const role = await c.dataSource.getRepository(RoleEntity).findOneByOrFail({
        code: name === 'finance' ? 'FINANCE' : name === 'admin' ? 'SYS_ADMIN' : 'SALES',
      });
      await c.dataSource.getRepository(UserRoleEntity).insert({ userId: user.id, roleId: role.id });
      tokens[name] = (
        await http().post('/api/v1/auth/login').send({ email: user.email, password }).expect(200)
      ).body.data.accessToken;
    }
    customerId = (
      await http()
        .post('/api/v1/customers')
        .set(auth())
        .send({ name: '客户成功虚构客户' })
        .expect(201)
    ).body.data.id;
  });
  afterAll(async () => {
    if (c) await closeTestApp(c);
  });
  it('uses scoped MySQL plans and keeps explicit finance isolation while SYS_ADMIN has full access', async () => {
    await http().post(path).set(auth('finance')).send(dto()).expect(403);
    await http().get(path).set(auth('admin')).expect(200);
    planId = (await http().post(path).set(auth()).send(dto()).expect(201)).body.data.id;
    await http()
      .get(path + '/' + planId)
      .set(auth('other'))
      .expect(404);
    expect((await http().get(path).set(auth('other')).expect(200)).body.data.total).toBe(0);
    const stats = (
      await http()
        .get(path + '/stats')
        .set(auth())
        .expect(200)
    ).body.data;
    expect(stats.plannedAmounts).toContainEqual({ currency: 'CNY', amount: '0.10', count: '1' });
  });
  it('guards record versions, explicitly labels manual assessments and requires confirmation before task writes', async () => {
    const before = await c.dataSource.getRepository(TaskEntity).count();
    await http()
      .post(path + '/' + planId + '/task')
      .set(auth())
      .send({ expectedVersion: 1, confirmed: false, reason: '未确认不得写入任务' })
      .expect(400);
    expect(await c.dataSource.getRepository(TaskEntity).count()).toBe(before);
    const task = (
      await http()
        .post(path + '/' + planId + '/task')
        .set(auth())
        .send({ expectedVersion: 1, confirmed: true, reason: '确认安排真实跟进任务' })
        .expect(201)
    ).body.data;
    expect(task.id).toBeTruthy();
    expect(await c.dataSource.getRepository(TaskEntity).count()).toBe(before + 1);
    await http()
      .patch(path + '/' + planId)
      .set(auth())
      .send({
        expectedVersion: 1,
        health: 'AT_RISK',
        assessment: '旧版本不能覆盖',
        reason: '过期更新',
      })
      .expect(409);
    const current = await get();
    await http()
      .patch(path + '/' + planId)
      .set(auth())
      .send({
        expectedVersion: current.version,
        health: 'AT_RISK',
        assessment: '人工核对发现原合同服务范围需要补充',
        reason: '更新人工评估依据',
      })
      .expect(200);
  });
  it('creates at most one actual CRM opportunity per plan without inventing a forecast or bypassing CRM checks', async () => {
    const before = await c.dataSource.getRepository(OpportunityEntity).count();
    const version = (await get()).version;
    const results = await Promise.all(
      [0, 1].map(() =>
        http()
          .post(path + '/' + planId + '/opportunity')
          .set(auth())
          .send({ expectedVersion: version, confirmed: true, reason: '确认依据计划创建续约商机' }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    opportunityId = results.find((r) => r.status === 201)!.body.data.id;
    expect(await c.dataSource.getRepository(OpportunityEntity).count()).toBe(before + 1);
    const row = await c.dataSource
      .getRepository(OpportunityEntity)
      .findOneByOrFail({ id: opportunityId });
    expect(row.stage).toBe('DISCOVERY');
    expect(row.probability).toBe(10);
    expect(row.amount).toBe('0.10');
  });
  it('requires actual won opportunity and signed matching contract before recording a achieved upsell', async () => {
    const change = async (status: string, extra: object = {}) =>
      http()
        .post(path + '/' + planId + '/state')
        .set(auth())
        .send({
          expectedVersion: (await get()).version,
          confirmed: true,
          status,
          reason: '核对业务事实后登记进展',
          ...extra,
        });
    expect((await change('WON')).status).toBe(409);
    expect((await change('IN_PROGRESS')).status).toBe(201);
    expect((await change('WON')).status).toBe(400);
    const contract = (
      await http()
        .post('/api/v1/contracts')
        .set(auth())
        .send({
          name: '续约新合同',
          customerId,
          opportunityId,
          amount: '0.10',
          signDate: '2026-01-01',
          archiveReference: 'SUCCESS-SYNTHETIC',
        })
        .expect(201)
    ).body.data;
    expect((await change('WON', { outcomeContractId: contract.id })).status).toBe(400);
    await http()
      .post('/api/v1/contracts/' + contract.id + '/status')
      .set(auth())
      .send({ status: 'SIGNED', signedConfirmed: true })
      .expect(201);
    expect((await change('WON', { outcomeContractId: contract.id })).status).toBe(409);
    for (const stage of ['QUALIFICATION', 'PROPOSAL', 'NEGOTIATION', 'WON'])
      await http()
        .post('/api/v1/opportunities/' + opportunityId + '/stage')
        .set(auth())
        .send({ stage, reason: '虚构客户确认成交' })
        .expect(201);
    expect((await change('WON', { outcomeContractId: contract.id })).status).toBe(201);
    expect((await get()).outcomeContractId).toBe(contract.id);
  });
  it('reconciles due follow-up reminders, audit and immediate parent data-scope revocation', async () => {
    const next = (
      await http()
        .post(path)
        .set(auth())
        .send({ ...dto(), name: '待跟进的增购计划', kind: 'UPSELL', currency: 'USD' })
        .expect(201)
    ).body.data;
    await c.dataSource
      .getRepository(SuccessPlanEntity)
      .update(next.id, { nextFollowUpAt: new Date(Date.now() - 1000) });
    expect(await c.app.get(SuccessPlanService).scan()).toBe(1);
    expect(await c.app.get(SuccessPlanService).scan()).toBe(0);
    const history = (
      await http()
        .get(path + '/' + planId + '/history')
        .set(auth())
        .expect(200)
    ).body.data.items;
    expect(history.length).toBeGreaterThan(3);
    await c.dataSource.getRepository(CustomerEntity).update(customerId, { ownerId: ids.other });
    try {
      await http()
        .get(path + '/' + planId)
        .set(auth())
        .expect(404);
      expect(
        (
          await http()
            .get(path + '/stats')
            .set(auth())
            .expect(200)
        ).body.data.byStatus,
      ).toEqual([]);
    } finally {
      await c.dataSource.getRepository(CustomerEntity).update(customerId, { ownerId: ids.owner });
    }
  });
  it('bounds generated task names and prevents archiving a source contract while the plan remains active', async () => {
    const contract = (
      await http()
        .post('/api/v1/contracts')
        .set(auth())
        .send({ name: '计划关联的草稿合同', customerId, amount: '0.10' })
        .expect(201)
    ).body.data;
    const long = (
      await http()
        .post(path)
        .set(auth())
        .send({ ...dto(), name: '续'.repeat(191), contractId: contract.id })
        .expect(201)
    ).body.data;
    const task = (
      await http()
        .post(path + '/' + long.id + '/task')
        .set(auth())
        .send({ expectedVersion: 1, confirmed: true, reason: '确认创建边界长度计划的跟进任务' })
        .expect(201)
    ).body.data;
    expect(
      [...(await c.dataSource.getRepository(TaskEntity).findOneByOrFail({ id: task.id })).name]
        .length,
    ).toBeLessThanOrEqual(191);
    await http()
      .delete('/api/v1/contracts/' + contract.id)
      .set(auth())
      .expect(409);
    await http()
      .post(path + '/' + long.id + '/state')
      .set(auth())
      .send({
        expectedVersion: 2,
        confirmed: true,
        status: 'CANCELLED',
        reason: '终止计划后再受控归档',
      })
      .expect(201);
    await http()
      .delete('/api/v1/contracts/' + contract.id)
      .set(auth())
      .expect(200);
  });
});
