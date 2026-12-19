import request from 'supertest';
import { createTestApp, createTestUser, closeTestApp, type TestContext } from './test-app';
import { seedCrm } from '../src/database/seeds/seed-crm';
import { seedFinance } from '../src/database/seeds/seed-finance';
import { RoleEntity } from '../src/database/entities/role.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { CustomerEntity } from '../src/crm/entities/customer.entity';
import { GraphService } from '../src/graph/graph.module';
import { KnowledgeGraphService } from '../src/graph/knowledge-graph.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import { BusinessDocumentBindingEntity } from '../src/documents/business-document-binding.entity';
describe('M6 delivery / real contract, milestones, acceptance, document and graph integration', () => {
  let c: TestContext,
    token: string,
    other: string,
    admin: string,
    otherId: string,
    ownerId: string,
    customerId: string,
    contractId: string,
    projectId: string,
    milestoneId: string;
  const http = () => request(c.app.getHttpServer());
  const auth = (value = token) => ({ Authorization: 'Bearer ' + value });
  const password = 'Delivery-Synthetic-123!';
  const project = async () =>
    (
      await http()
        .get('/api/v1/delivery/projects/' + projectId)
        .set(auth())
        .expect(200)
    ).body.data;
  const milestone = async () =>
    (await http().get(`/api/v1/delivery/projects/${projectId}/milestones`).set(auth()).expect(200))
      .body.data.items[0];
  beforeAll(async () => {
    c = await createTestApp();
    await c.rbacSeed.seedDefaults();
    await seedCrm(c.dataSource);
    await seedFinance(c.dataSource);
    await c.app.get(GraphService).execute('MATCH (n:DocCRMEntity) DETACH DELETE n');
    for (const name of ['owner', 'other', 'admin']) {
      const user = await createTestUser(c, name + '@delivery.test', password);
      if (name === 'owner') ownerId = user.id;
      if (name === 'other') otherId = user.id;
      const role = await c.dataSource
        .getRepository(RoleEntity)
        .findOneByOrFail({ code: name === 'admin' ? 'SYS_ADMIN' : 'SALES' });
      await c.dataSource.getRepository(UserRoleEntity).insert({ userId: user.id, roleId: role.id });
      const value = (
        await http().post('/api/v1/auth/login').send({ email: user.email, password }).expect(200)
      ).body.data.accessToken;
      if (name === 'owner') token = value;
      else if (name === 'other') other = value;
      else admin = value;
    }
    customerId = (
      await http().post('/api/v1/customers').set(auth()).send({ name: '交付虚构客户' }).expect(201)
    ).body.data.id;
    contractId = (
      await http()
        .post('/api/v1/contracts')
        .set(auth())
        .send({
          name: '交付虚构合同',
          customerId,
          amount: '0.00',
          signDate: '2026-01-01',
          archiveReference: 'DELIVERY-SYNTHETIC-ONLY',
        })
        .expect(201)
    ).body.data.id;
  });
  afterAll(async () => {
    if (c) {
      await c.app.get(GraphService).execute('MATCH (n:DocCRMEntity) DETACH DELETE n');
      await closeTestApp(c);
    }
  });
  it('requires actual signed contract and grants SYS_ADMIN project creation without widening ordinary scopes', async () => {
    const dto = { name: '交付计划', contractId, startDate: '2026-01-01', dueDate: '2026-02-01' };
    await http().post('/api/v1/delivery/projects').set(auth()).send(dto).expect(409);
    await http()
      .post(`/api/v1/contracts/${contractId}/status`)
      .set(auth())
      .send({ status: 'SIGNED', signedConfirmed: true })
      .expect(201);
    await http().post('/api/v1/delivery/projects').set(auth(admin)).send(dto).expect(201);
    await http()
      .post('/api/v1/delivery/projects')
      .set(auth())
      .send({ ...dto, ownerId: otherId })
      .expect(403);
    projectId = (await http().post('/api/v1/delivery/projects').set(auth()).send(dto).expect(201))
      .body.data.id;
    await http()
      .get('/api/v1/delivery/projects/' + projectId)
      .set(auth(other))
      .expect(404);
    expect(
      (await http().get('/api/v1/delivery/projects').set(auth(other)).expect(200)).body.data.total,
    ).toBe(0);
  });
  it('protects a draft contract from archive while historical document bindings remain', async () => {
    const draftContractId = (
      await http()
        .post('/api/v1/contracts')
        .set(auth())
        .send({
          name: '存在协同文档的草稿合同',
          customerId,
          amount: '0.00',
          signDate: '2026-01-01',
          archiveReference: 'DELIVERY-DRAFT-DOC-BINDING',
        })
        .expect(201)
    ).body.data.id;
    await c.dataSource.getRepository(BusinessDocumentBindingEntity).save(
      Object.assign(new BusinessDocumentBindingEntity(), {
        businessType: 'contract',
        businessId: draftContractId,
        docId: 'delivery-contract-archive-' + draftContractId,
        name: '合同协同资料',
        category: 'CONTRACT',
        description: null,
        status: 'ARCHIVED',
        createdBy: ownerId,
        archivedBy: ownerId,
        archivedAt: new Date(),
      }),
    );
    await http()
      .delete('/api/v1/contracts/' + draftContractId)
      .set(auth())
      .expect(409);
  });
  it('filters service tickets by delivery and returns readable linked business names', async () => {
    const customerProjects = await http()
      .get('/api/v1/delivery/projects')
      .query({ customerId })
      .set(auth())
      .expect(200);
    expect(customerProjects.body.data.total).toBe(1);
    expect(customerProjects.body.data.items[0].id).toBe(projectId);
    const created = await http()
      .post('/api/v1/service/tickets')
      .set(auth())
      .send({
        name: '交付项目关联服务请求',
        description: '验证交付项目与服务工单之间的双向关联。',
        customerId,
        contractId,
        deliveryId: projectId,
        responseDueAt: '2026-12-15T09:00:00.000Z',
        dueAt: '2026-12-20T09:00:00.000Z',
      })
      .expect(201);
    const result = await http()
      .get('/api/v1/service/tickets')
      .query({ deliveryId: projectId })
      .set(auth())
      .expect(200);
    expect(result.body.data.total).toBe(1);
    expect(result.body.data.items[0].id).toBe(created.body.data.id);
    expect(result.body.data.items[0].customerName).toBe('交付虚构客户');
    expect(result.body.data.items[0].contractName).toBe('交付虚构合同');
    expect(result.body.data.items[0].deliveryName).toBe('交付计划');

    const successPlan = await http()
      .post('/api/v1/customer-success/plans')
      .set(auth())
      .send({
        name: '交付后客户使用跟进',
        customerId,
        ticketId: created.body.data.id,
        contractId,
        kind: 'RETENTION',
        health: 'HEALTHY',
        assessment: '客户已进入实际使用阶段，需要跟进交付后的使用反馈。',
        targetDate: '2026-12-31',
        nextFollowUpAt: '2026-12-10T09:00:00.000Z',
        expectedAmount: '100.00',
        currency: 'CNY',
      })
      .expect(201);
    const byTicket = await http()
      .get('/api/v1/customer-success/plans')
      .query({ ticketId: created.body.data.id })
      .set(auth())
      .expect(200);
    expect(byTicket.body.data.total).toBe(1);
    expect(byTicket.body.data.items[0].id).toBe(successPlan.body.data.id);
    const byContract = await http()
      .get('/api/v1/customer-success/plans')
      .query({ contractId })
      .set(auth())
      .expect(200);
    expect(byContract.body.data.total).toBe(1);
    expect(byContract.body.data.items[0].id).toBe(successPlan.body.data.id);
  });
  it('guards state transitions, parent completion and optimistic versions', async () => {
    await http()
      .post(`/api/v1/delivery/projects/${projectId}/state`)
      .set(auth())
      .send({ expectedVersion: 1, status: 'ACCEPTED', reason: '不能跳过交付' })
      .expect(409);
    await http()
      .post(`/api/v1/delivery/projects/${projectId}/state`)
      .set(auth())
      .send({ expectedVersion: 1, status: 'ACTIVE', reason: '正式开始交付' })
      .expect(201);
    await http()
      .post(`/api/v1/delivery/projects/${projectId}/state`)
      .set(auth())
      .send({ expectedVersion: 1, status: 'BLOCKED', reason: '过期版本' })
      .expect(409);
    await http()
      .post(`/api/v1/contracts/${contractId}/status`)
      .set(auth())
      .send({ status: 'COMPLETED' })
      .expect(409);
    await http()
      .post(`/api/v1/contracts/${contractId}/status`)
      .set(auth())
      .send({ status: 'VOID', reason: '不能跳过交付处理' })
      .expect(409);
    await http()
      .post(`/api/v1/delivery/projects/${projectId}/state`)
      .set(auth())
      .send({
        expectedVersion: (await project()).version,
        status: 'ACCEPTED',
        reason: '不能空项目验收',
        acceptanceReference: 'NO-EVIDENCE',
      })
      .expect(409);
  });
  it('tracks real task progress, blockers and acceptance evidence before accepting the whole project', async () => {
    await http()
      .post(`/api/v1/delivery/projects/${projectId}/milestones`)
      .set(auth())
      .send({
        expectedProjectVersion: (await project()).version,
        name: '超出计划的任务',
        dueDate: '2027-01-01',
      })
      .expect(400);
    milestoneId = (
      await http()
        .post(`/api/v1/delivery/projects/${projectId}/milestones`)
        .set(auth())
        .send({
          expectedProjectVersion: (await project()).version,
          name: '部署和验收',
          dueDate: '2026-02-01',
        })
        .expect(201)
    ).body.data.id;
    const state = (status: string, progress: number, acceptanceReference?: string) =>
      http()
        .post(`/api/v1/delivery/projects/${projectId}/milestones/${milestoneId}/state`)
        .set(auth())
        .send({
          expectedVersion: 0,
          status,
          progress,
          reason: '虚构测试记录',
          acceptanceReference,
        });
    await state('IN_PROGRESS', 30).expect(400);
    const change = async (status: string, progress: number, acceptanceReference?: string) =>
      http()
        .post(`/api/v1/delivery/projects/${projectId}/milestones/${milestoneId}/state`)
        .set(auth())
        .send({
          expectedVersion: (await milestone()).version,
          status,
          progress,
          reason: '真实流程测试的虚构记录',
          acceptanceReference,
        });
    expect((await change('IN_PROGRESS', 30)).status).toBe(201);
    expect((await change('BLOCKED', 30)).status).toBe(201);
    expect((await milestone()).issue).toContain('虚构记录');
    expect((await change('IN_PROGRESS', 80)).status).toBe(201);
    expect((await change('SUBMITTED', 80)).status).toBe(400);
    expect((await change('SUBMITTED', 100)).status).toBe(201);
    expect((await change('ACCEPTED', 100)).status).toBe(400);
    expect((await change('ACCEPTED', 100, 'SYNTHETIC-ACCEPTANCE-001')).status).toBe(201);
    expect(
      (
        await http()
          .get(`/api/v1/delivery/projects/${projectId}/milestones`)
          .set(auth())
          .expect(200)
      ).body.data.progress,
    ).toBe(100);
  });
  it('uses current parent authorization for documents, graph nodes and deadline notifications', async () => {
    const document = (
      await http()
        .post('/api/v1/documents/local')
        .set(auth())
        .field('businessType', 'delivery')
        .field('businessId', projectId)
        .field('name', '交付验收材料')
        .field('category', 'OTHER')
        .attach('file', Buffer.from('虚构交付验收证据'), 'delivery.txt')
        .expect(201)
    ).body.data;
    await http()
      .get('/api/v1/documents/local/' + document.id)
      .set(auth(other))
      .expect(404);
    await c.app.get(NotificationsService).scan(new Date('2026-02-02T00:00:00Z'));
    const notices = await http().get('/api/v1/notifications').set(auth()).expect(200);
    expect(
      notices.body.data.items.some(
        (row: { resourceCode: string }) => row.resourceCode === 'delivery',
      ),
    ).toBe(true);
    await c.app.get(KnowledgeGraphService).pump();
    let projected = false;
    for (let i = 0; i < 80; i++) {
      const graph = await http()
        .get(`/api/v1/graph/query?kind=delivery&id=${projectId}&depth=1`)
        .set(auth())
        .expect(200);
      if (graph.body.data.nodes.some((row: { kind: string }) => row.kind === 'milestone')) {
        projected = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(projected).toBe(true);
    await c.dataSource.getRepository(CustomerEntity).update(customerId, { ownerId: otherId });
    try {
      await http()
        .get('/api/v1/delivery/projects/' + projectId)
        .set(auth())
        .expect(404);
      await http()
        .get('/api/v1/documents/local/' + document.id)
        .set(auth())
        .expect(404);
      await http().get(`/api/v1/graph/query?kind=delivery&id=${projectId}`).set(auth()).expect(404);
    } finally {
      await c.dataSource.getRepository(CustomerEntity).update(customerId, { ownerId });
    }
  });
  it('records project acceptance and permits financial closure only after delivery is complete', async () => {
    await http()
      .post(`/api/v1/delivery/projects/${projectId}/state`)
      .set(auth())
      .send({
        expectedVersion: (await project()).version,
        status: 'ACCEPTED',
        reason: '所有任务已验收，核对材料',
        acceptanceReference: 'SYNTHETIC-PROJECT-ACCEPTANCE',
      })
      .expect(201);
    expect((await project()).acceptedAt).toBeTruthy();
    await http()
      .post(`/api/v1/delivery/projects/${projectId}/milestones`)
      .set(auth())
      .send({
        expectedProjectVersion: (await project()).version,
        name: '关闭后不得新增',
        dueDate: '2026-02-01',
      })
      .expect(409);
    await http()
      .post(`/api/v1/contracts/${contractId}/status`)
      .set(auth())
      .send({ status: 'COMPLETED' })
      .expect(201);
    const events = (
      await http().get(`/api/v1/delivery/projects/${projectId}/history`).set(auth()).expect(200)
    ).body.data.items;
    expect(events.length).toBeGreaterThan(5);
  });
});
