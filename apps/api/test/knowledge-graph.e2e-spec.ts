import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createTestApp, createTestUser, closeTestApp, type TestContext } from './test-app';
import { seedCrm } from '../src/database/seeds/seed-crm';
import { RoleEntity } from '../src/database/entities/role.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { CustomerEntity } from '../src/crm/entities/customer.entity';
import { GraphOutboxEntity, GraphRebuildEntity } from '../src/graph/graph-outbox.entity';
import { KnowledgeGraphService } from '../src/graph/knowledge-graph.service';
import { GraphService } from '../src/graph/graph.module';
import { graphKey } from '../src/graph/graph-ontology';
describe('M4 real MySQL outbox / Bull / FalkorDB projection', () => {
  let context: TestContext;
  let service: KnowledgeGraphService;
  let ownerToken: string;
  let otherToken: string;
  let adminToken: string;
  let ownerId: string;
  let otherId: string;
  let customerId: string;
  let contactId: string;
  let opportunityId: string;
  const password = 'Graph-Synthetic-Password-123!';
  const http = () => request(context.app.getHttpServer());
  const auth = (token = ownerToken) => ({ Authorization: 'Bearer ' + token });
  async function settle() {
    await service.pump();
    for (let i = 0; i < 150; i++) {
      const outstanding = await context.dataSource
        .getRepository(GraphOutboxEntity)
        .createQueryBuilder('e')
        .where("e.status!='DONE'")
        .getCount();
      if (!outstanding) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('Graph outbox did not settle');
  }
  beforeAll(async () => {
    context = await createTestApp();
    service = context.app.get(KnowledgeGraphService);
    // Test graph is explicitly isolated; remove only this feature's projection label.
    await context.app.get(GraphService).execute('MATCH (n:DocCRMEntity) DETACH DELETE n');
    const admin = await createTestUser(context, 'graph-admin@doccrm.test', password);
    const owner = await createTestUser(context, 'graph-owner@doccrm.test', password);
    const other = await createTestUser(context, 'graph-other@doccrm.test', password);
    ownerId = owner.id;
    otherId = other.id;
    await context.rbacSeed.seedDefaults(admin.email);
    await seedCrm(context.dataSource);
    const sales = await context.dataSource
      .getRepository(RoleEntity)
      .findOneByOrFail({ code: 'SALES' });
    await context.dataSource.getRepository(UserRoleEntity).insert([
      { userId: ownerId, roleId: sales.id },
      { userId: otherId, roleId: sales.id },
    ]);
    for (const [email, set] of [
      [admin.email, (value: string) => (adminToken = value)],
      [owner.email, (value: string) => (ownerToken = value)],
      [other.email, (value: string) => (otherToken = value)],
    ] as const) {
      const response = await http()
        .post('/api/v1/auth/login')
        .send({ email, password })
        .expect(200);
      set(response.body.data.accessToken);
    }
    customerId = (
      await http()
        .post('/api/v1/customers')
        .set(auth())
        .send({ name: '图谱虚构客户', customerType: 'ENTERPRISE', status: 'PROSPECT' })
        .expect(201)
    ).body.data.id;
    contactId = (
      await http()
        .post('/api/v1/contacts')
        .set(auth())
        .send({ name: '图谱虚构联系人', customerId, isPrimary: true })
        .expect(201)
    ).body.data.id;
    opportunityId = (
      await http()
        .post('/api/v1/opportunities')
        .set(auth())
        .send({
          name: '图谱虚构商机',
          customerId,
          primaryContactId: contactId,
          amount: '12000.00',
          currency: 'CNY',
          riskLevel: 'LOW',
        })
        .expect(201)
    ).body.data.id;
  });
  afterAll(async () => {
    if (context) {
      await context.app.get(GraphService).execute('MATCH (n:DocCRMEntity) DETACH DELETE n');
      await closeTestApp(context);
    }
  });
  it('writes an outbox event in the business transaction and synchronizes real facts', async () => {
    expect(
      await context.dataSource
        .getRepository(GraphOutboxEntity)
        .existsBy({ sourceKind: 'customer', sourceId: customerId }),
    ).toBe(true);
    await settle();
    const result = await http()
      .get('/api/v1/graph/query')
      .set(auth())
      .query({ kind: 'customer', id: customerId, depth: 2 })
      .expect(200);
    expect(result.body.data.nodes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: customerId }),
        expect.objectContaining({ id: contactId }),
        expect.objectContaining({ id: opportunityId }),
      ]),
    );
    expect(
      result.body.data.edges.some((edge: { type: string }) => edge.type === 'CONTACT_OF'),
    ).toBe(true);
  });
  it('rolls back the source and outbox together', async () => {
    const id = randomUUID();
    const original = await context.dataSource
      .getRepository(CustomerEntity)
      .findOneByOrFail({ id: customerId });
    await expect(
      context.dataSource.transaction(async (manager) => {
        await manager
          .getRepository(CustomerEntity)
          .save({
            ...original,
            id,
            name: '回滚测试',
            normalizedName: 'rollback' + id,
            customerCode: 'CUS-' + id,
          });
        expect(await manager.getRepository(GraphOutboxEntity).existsBy({ sourceId: id })).toBe(
          true,
        );
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(await context.dataSource.getRepository(CustomerEntity).existsBy({ id })).toBe(false);
    expect(
      await context.dataSource.getRepository(GraphOutboxEntity).existsBy({ sourceId: id }),
    ).toBe(false);
  });
  it('supports scoped node search, layered traversal and a validated relationship path', async () => {
    const search = await http()
      .get('/api/v1/graph/search')
      .set(auth())
      .query({ kind: 'customer', q: '图谱' })
      .expect(200);
    expect(search.body.data.total).toBe(1);
    const graph = await http()
      .get('/api/v1/graph/query')
      .set(auth())
      .query({
        kind: 'customer',
        id: customerId,
        depth: 3,
        target: graphKey('opportunity', opportunityId),
      })
      .expect(200);
    expect(graph.body.data.path[0]).toBe(graphKey('customer', customerId));
    expect(graph.body.data.path.at(-1)).toBe(graphKey('opportunity', opportunityId));
    await http()
      .get('/api/v1/graph/query')
      .set(auth())
      .query({ kind: 'customer', id: customerId, cypher: 'MATCH (n) RETURN n' })
      .expect(400);
  });
  it('denies cross-owner roots and never exposes unauthorized neighboring business nodes', async () => {
    await http()
      .get('/api/v1/graph/query')
      .set(auth(otherToken))
      .query({ kind: 'customer', id: customerId, depth: 3 })
      .expect(404);
    const search = await http()
      .get('/api/v1/graph/search')
      .set(auth(otherToken))
      .query({ kind: 'customer', q: '图谱' })
      .expect(200);
    expect(search.body.data.total).toBe(0);
    await http().get('/api/v1/graph/status').set(auth()).expect(403);
  });
  it('revalidates access against MySQL while the projection still contains the old ownership', async () => {
    await context.dataSource.getRepository(CustomerEntity).update(customerId, { ownerId: otherId });
    try {
      await http()
        .get('/api/v1/graph/query')
        .set(auth())
        .query({ kind: 'customer', id: customerId })
        .expect(404);
    } finally {
      await context.dataSource.getRepository(CustomerEntity).update(customerId, { ownerId });
    }
  });
  it('replays the same event idempotently and removes source-deleted nodes', async () => {
    const event = await context.dataSource
      .getRepository(GraphOutboxEntity)
      .findOneByOrFail({ sourceKind: 'contact', sourceId: contactId });
    await service.process(event.id);
    await service.process(event.id);
    await http()
      .patch(`/api/v1/opportunities/${opportunityId}`)
      .set(auth())
      .send({ primaryContactId: null })
      .expect(200);
    await http().delete(`/api/v1/contacts/${contactId}`).set(auth()).expect(200);
    await settle();
    const result = await http()
      .get('/api/v1/graph/query')
      .set(auth())
      .query({ kind: 'customer', id: customerId, depth: 2 })
      .expect(200);
    expect(result.body.data.nodes.some((node: { id: string }) => node.id === contactId)).toBe(
      false,
    );
  });
  it('offers audited rebuild, real projection statistics and count consistency results to administrators', async () => {
    const response = await http().post('/api/v1/graph/rebuild').set(auth(adminToken)).expect(201);
    const id = response.body.data.id;
    for (let i = 0; i < 200; i++) {
      const row = await context.dataSource
        .getRepository(GraphRebuildEntity)
        .findOneByOrFail({ id });
      if (row.status === 'DONE') break;
      if (row.status === 'FAILED') throw new Error('Rebuild failed');
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(
      (await context.dataSource.getRepository(GraphRebuildEntity).findOneByOrFail({ id })).status,
    ).toBe('DONE');
    const status = await http().get('/api/v1/graph/status').set(auth(adminToken)).expect(200);
    expect(status.body.data.graphAvailable).toBe(true);
    expect(status.body.data.graphStats.nodes).toBeGreaterThan(0);
    const consistency = await http()
      .get('/api/v1/graph/consistency')
      .set(auth(adminToken))
      .expect(200);
    expect(
      consistency.body.data.items.find((row: { kind: string }) => row.kind === 'customer')
        .countsMatch,
    ).toBe(true);
  });
});
