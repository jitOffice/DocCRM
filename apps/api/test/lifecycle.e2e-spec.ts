import request from 'supertest';
import { createTestApp, createTestUser, closeTestApp, type TestContext } from './test-app';
import { seedCrm } from '../src/database/seeds/seed-crm';
import { RoleEntity } from '../src/database/entities/role.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { OperationLogEntity } from '../src/database/entities/operation-log.entity';
import { LeadEntity } from '../src/crm/entities/lead.entity';
describe('M6 lifecycle / real MySQL public pool, concurrency and scoped duplicate detection', () => {
  let c: TestContext;
  let owner: string, other: string, plain: string;
  let otherId: string;
  let lead: { id: string; updatedAt: string };
  let customer: { id: string; updatedAt: string };
  const password = 'Lifecycle-Synthetic-123!';
  const http = () => request(c.app.getHttpServer());
  const auth = (token = owner) => ({ Authorization: 'Bearer ' + token });
  beforeAll(async () => {
    c = await createTestApp();
    await c.rbacSeed.seedDefaults();
    await seedCrm(c.dataSource);
    const sales = await c.dataSource.getRepository(RoleEntity).findOneByOrFail({ code: 'SALES' });
    for (const name of ['owner', 'other', 'plain']) {
      const user = await createTestUser(c, name + '@lifecycle.test', password);
      if (name === 'other') otherId = user.id;
      if (name !== 'plain')
        await c.dataSource
          .getRepository(UserRoleEntity)
          .insert({ userId: user.id, roleId: sales.id });
      const token = (
        await http().post('/api/v1/auth/login').send({ email: user.email, password }).expect(200)
      ).body.data.accessToken;
      if (name === 'owner') owner = token;
      else if (name === 'other') other = token;
      else plain = token;
    }
    customer = (
      await http()
        .post('/api/v1/customers')
        .set(auth())
        .send({ name: '生命周期虚构客户' })
        .expect(201)
    ).body.data;
    lead = (
      await http()
        .post('/api/v1/leads')
        .set(auth())
        .send({
          name: '虚构线索池',
          companyName: '生命周期虚构公司',
          contactName: '测试联系人',
          phone: '13800000000',
          email: 'synthetic@lifecycle.test',
          estimatedAmount: '12.00',
        })
        .expect(201)
    ).body.data;
  });
  afterAll(async () => {
    if (c) await closeTestApp(c);
  });
  it('detects actual visible duplicates without exposing another owner or personal contact fields', async () => {
    const customerResult = await http()
      .get('/api/v1/crm/lifecycle/duplicates')
      .set(auth())
      .query({ kind: 'customer', name: ' 生命周期虚构客户 ' })
      .expect(200);
    expect(customerResult.body.data.items.map((row: { id: string }) => row.id)).toEqual([
      customer.id,
    ]);
    const result = await http()
      .get('/api/v1/crm/lifecycle/duplicates')
      .set(auth())
      .query({ kind: 'lead', name: '不存在名称', email: 'synthetic@lifecycle.test' })
      .expect(200);
    expect(result.body.data.total).toBe(1);
    expect(JSON.stringify(result.body.data)).not.toContain('13800000000');
    const hidden = await http()
      .get('/api/v1/crm/lifecycle/duplicates')
      .set(auth(other))
      .query({ kind: 'customer', name: '生命周期虚构客户' })
      .expect(200);
    expect(hidden.body.data.total).toBe(0);
    await http().get('/api/v1/crm/lifecycle/pool?kind=customer').set(auth(plain)).expect(403);
  });
  it('enforces current record scope and optimistic confirmation before release', async () => {
    await http()
      .post(`/api/v1/crm/lifecycle/leads/${lead.id}/release`)
      .set(auth(other))
      .send({ expectedUpdatedAt: lead.updatedAt, reason: '测试回收' })
      .expect(403);
    await http()
      .post(`/api/v1/crm/lifecycle/leads/${lead.id}/release`)
      .set(auth())
      .send({ expectedUpdatedAt: '2000-01-01T00:00:00Z', reason: '过期确认' })
      .expect(409);
    await http()
      .post(`/api/v1/crm/lifecycle/leads/${lead.id}/release`)
      .set(auth())
      .send({ expectedUpdatedAt: lead.updatedAt, reason: '回收后重新安排跟进' })
      .expect(201);
    await http().get(`/api/v1/leads/${lead.id}`).set(auth()).expect(404);
    await http()
      .patch(`/api/v1/leads/${lead.id}`)
      .set(auth())
      .send({ name: '绕过公海修改' })
      .expect(404);
  });
  it('exposes a deliberate pool summary and atomically permits only one concurrent claimant', async () => {
    const list = await http()
      .get('/api/v1/crm/lifecycle/pool?kind=lead')
      .set(auth(other))
      .expect(200);
    expect(list.body.data.total).toBe(1);
    const row = list.body.data.items[0];
    const raw = JSON.stringify(row);
    expect(raw).not.toContain('contactName');
    expect(raw).not.toContain('phone');
    expect(raw).not.toContain('email');
    expect(raw).not.toContain('ownerId');
    expect(raw).not.toContain('poolReason');
    const responses = await Promise.all(
      [owner, other].map((token) =>
        http()
          .post(`/api/v1/crm/lifecycle/leads/${lead.id}/claim`)
          .set(auth(token))
          .send({ expectedUpdatedAt: row.updatedAt, reason: '领取后跟进' }),
      ),
    );
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    const winner = responses[0].status === 201 ? owner : other;
    const loser = winner === owner ? other : owner;
    expect(
      (await http().get(`/api/v1/leads/${lead.id}`).set(auth(winner)).expect(200)).body.data.status,
    ).toBe('ASSIGNED');
    await http().get(`/api/v1/leads/${lead.id}`).set(auth(loser)).expect(404);
    const logs = await c.dataSource
      .getRepository(OperationLogEntity)
      .find({ where: { resourceId: lead.id } });
    expect(logs.filter((log) => log.action === 'crm.lead.pool_claimed')).toHaveLength(1);
  });
  it('hides local documents immediately on release and restores only the new owner access on claim', async () => {
    const document = (
      await http()
        .post('/api/v1/documents/local')
        .set(auth())
        .field('businessType', 'customer')
        .field('businessId', customer.id)
        .field('name', '公海私有证据')
        .field('category', 'OTHER')
        .attach('file', Buffer.from('仅供客户负责人读取的虚构资料'), 'pool.txt')
        .expect(201)
    ).body.data;
    await http()
      .post(`/api/v1/crm/lifecycle/customers/${customer.id}/release`)
      .set(auth())
      .send({ expectedUpdatedAt: customer.updatedAt, reason: '客户暂无进行中的业务，进入公海' })
      .expect(201);
    await http().get(`/api/v1/documents/local/${document.id}`).set(auth()).expect(404);
    const row = (
      await http().get('/api/v1/crm/lifecycle/pool?kind=customer').set(auth(other)).expect(200)
    ).body.data.items[0];
    await http()
      .post(`/api/v1/crm/lifecycle/customers/${customer.id}/claim`)
      .set(auth(other))
      .send({ expectedUpdatedAt: row.updatedAt, reason: '安排新的负责人跟进' })
      .expect(201);
    await http().get(`/api/v1/documents/local/${document.id}`).set(auth(other)).expect(200);
    await http().get(`/api/v1/documents/local/${document.id}`).set(auth()).expect(404);
  });
  it('blocks recovery of converted leads and customers with an open opportunity', async () => {
    const created = (
      await http()
        .post('/api/v1/leads')
        .set(auth())
        .send({
          name: '已转化来源',
          companyName: '来源公司',
          contactName: '测试',
          estimatedAmount: '0.00',
        })
        .expect(201)
    ).body.data;
    await c.dataSource.getRepository(LeadEntity).update(created.id, { status: 'CONVERTED' });
    const latest = await c.dataSource.getRepository(LeadEntity).findOneByOrFail({ id: created.id });
    await http()
      .post(`/api/v1/crm/lifecycle/leads/${created.id}/release`)
      .set(auth())
      .send({ expectedUpdatedAt: latest.updatedAt.toISOString(), reason: '不允许回收' })
      .expect(409);
    await http()
      .post('/api/v1/opportunities')
      .set(auth(other))
      .send({ name: '进行中商机', customerId: customer.id, amount: '1.00' })
      .expect(201);
    const current = (
      await http().get(`/api/v1/customers/${customer.id}`).set(auth(other)).expect(200)
    ).body.data;
    await http()
      .post(`/api/v1/crm/lifecycle/customers/${customer.id}/release`)
      .set(auth(other))
      .send({ expectedUpdatedAt: current.updatedAt, reason: '不允许影响进行中的业务' })
      .expect(409);
    expect(
      (await c.dataSource.getRepository(LeadEntity).findOneByOrFail({ id: lead.id })).isPublicPool,
    ).toBe(false);
    expect(otherId).toBeTruthy();
  });
});
