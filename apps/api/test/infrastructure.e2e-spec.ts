import request from 'supertest';
import { createTestApp, type TestContext } from './test-app';

describe('DocCRM API integration', () => {
  let context: TestContext;

  beforeAll(async () => {
    context = await createTestApp();
  });

  afterAll(async () => {
    await context.app.close();
  });

  it('reports liveness', async () => {
    const response = await request(context.app.getHttpServer()).get('/health/live').expect(200);

    expect(response.body.code).toBe(0);
    expect(response.body.data.status).toBe('ok');
    expect(response.body.traceId).toBeTruthy();
  });

  it('reports readiness with MySQL and Redis up', async () => {
    const response = await request(context.app.getHttpServer()).get('/health/ready').expect(200);

    expect(response.body.code).toBe(0);
    expect(response.body.data.status).toBe('ok');
    expect(response.body.data.dependencies.mysql.status).toBe('up');
    expect(response.body.data.dependencies.redis.status).toBe('up');
  });

  it('reports FalkorDB and Bull queue diagnostics', async () => {
    const response = await request(context.app.getHttpServer())
      .get('/health/dependencies')
      .expect(200);

    expect(response.body.data.status).toBe('ok');
    expect(response.body.data.dependencies.falkordb.status).toBe('up');
    expect(response.body.data.dependencies.queue.status).toBe('up');
  });

  it('connects to Redis and executes PING', async () => {
    await expect(context.redis.ping()).resolves.toBe('PONG');
  });

  it('connects to FalkorDB and executes a basic Cypher query', async () => {
    const result = await context.graph.execute<unknown>('RETURN 1 AS one');
    const serialized = JSON.stringify(result);

    expect(serialized).toContain('one');
    expect(serialized).toContain('1');
  });

  it('executes a MySQL query', async () => {
    const result = await context.dataSource.query<Array<{ value: number }>>('SELECT 1 AS value');

    expect(Number(result[0]?.value)).toBe(1);
  });

  it('rolls back a failed transaction', async () => {
    const email = `tx-${Date.now()}@doccrm.com`;

    await expect(
      context.dataSource.transaction(async (manager) => {
        await manager.query(
          'INSERT INTO sys_user (id, username, email, password_hash, display_name, status) VALUES (UUID(), ?, ?, ?, ?, ?)',
          ['tx_user', email, 'not-used', '事务测试', 'ACTIVE'],
        );
        throw new Error('force rollback');
      }),
    ).rejects.toThrow('force rollback');

    const rows = await context.dataSource.query('SELECT id FROM sys_user WHERE email = ?', [email]);
    expect(rows).toHaveLength(0);
  });
});
