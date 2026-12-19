import { ConfigService } from '@nestjs/config';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { createTestApp, createTestUser, closeTestApp, type TestContext } from './test-app';
import { RoleEntity } from '../src/database/entities/role.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { AiProviderEntity, AiCallLogEntity } from '../src/ai/ai-provider.entity';

// Local HTTP protocol fixture; verifies the real adapter/network/database, not a live LLM deployment.
describe('M3-C providers with real MySQL and HTTP transport', () => {
  let context: TestContext;
  let server: Server;
  let baseUrl: string;
  let adminToken: string;
  let salesToken: string;
  let id: string;
  let calls = 0;
  let mode = 'success';
  const password = 'Ai-Provider-Synthetic-123!';
  const secret = 'synthetic-provider-key-not-real';
  const http = () => request(context.app.getHttpServer());
  const auth = (token = adminToken) => ({ Authorization: 'Bearer ' + token });
  const dto = () => ({
    name: '隔离协议测试服务商',
    baseUrl,
    model: 'protocol-fixture',
    apiKey: secret,
    timeoutMs: 1000,
    retries: 1,
  });
  beforeAll(async () => {
    server = createServer(async (req, res) => {
      for await (const _chunk of req) {
        void _chunk;
      }
      calls++;
      if (mode === 'timeout') {
        setTimeout(() => {
          res.end();
        }, 1300);
        return;
      }
      if (mode === 'retry' && calls === 1) {
        res.writeHead(429);
        res.end('sensitive upstream message');
        return;
      }
      if (mode === 'auth') {
        res.writeHead(401);
        res.end(secret);
        return;
      }
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          choices: [{ message: { content: '连接成功' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 5, completion_tokens: 2 },
        }),
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    baseUrl = origin + '/v1';
    process.env.AI_ALLOWED_ORIGINS = origin;
    context = await createTestApp();
    context.app.get(ConfigService).set('_PROCESS_ENV_VALIDATED.AI_ALLOWED_ORIGINS', origin);
    const admin = await createTestUser(context, 'provider-admin@doccrm.test', password);
    const sales = await createTestUser(context, 'provider-sales@doccrm.test', password);
    await context.rbacSeed.seedDefaults(admin.email);
    const role = await context.dataSource
      .getRepository(RoleEntity)
      .findOneByOrFail({ code: 'SALES' });
    await context.dataSource
      .getRepository(UserRoleEntity)
      .insert({ userId: sales.id, roleId: role.id });
    for (const [email, set] of [
      [admin.email, (value: string) => (adminToken = value)],
      [sales.email, (value: string) => (salesToken = value)],
    ] as const) {
      const response = await http()
        .post('/api/v1/auth/login')
        .send({ email, password })
        .expect(200);
      set(response.body.data.accessToken);
    }
  });
  afterAll(async () => {
    if (context) await closeTestApp(context);
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  it('saves an encrypted key and never returns cleartext or ciphertext', async () => {
    const response = await http()
      .post('/api/v1/ai/providers')
      .set(auth())
      .send(dto())
      .expect((response) => {
        if (response.status !== 201) throw new Error(response.body.message);
      })
      .expect(201);
    id = response.body.data.id;
    expect(response.body.data.hasKey).toBe(true);
    expect(response.body.data).not.toHaveProperty('encryptedKey');
    expect(JSON.stringify(response.body)).not.toContain(secret);
    const stored = await context.dataSource
      .getRepository(AiProviderEntity)
      .createQueryBuilder('p')
      .addSelect('p.encryptedKey')
      .where('p.id=:id', { id })
      .getOneOrFail();
    expect(stored.encryptedKey).not.toContain(secret);
    expect(stored.encryptedKey).toContain('.');
  });
  it('enforces provider administration and denies URL/parameter abuse', async () => {
    await http().get('/api/v1/ai/providers').set(auth(salesToken)).expect(403);
    await http().post(`/api/v1/ai/providers/${id}/test`).set(auth(salesToken)).expect(403);
    await http()
      .post('/api/v1/ai/providers')
      .set(auth())
      .send({ ...dto(), baseUrl: 'http://169.254.169.254/latest' })
      .expect(400);
    await http()
      .post('/api/v1/ai/providers')
      .set(auth())
      .send({ ...dto(), baseUrl: baseUrl + '?secret=bad' })
      .expect(400);
    await http()
      .post('/api/v1/ai/providers')
      .set(auth())
      .send({ ...dto(), ownerId: 'override' })
      .expect(400);
  });
  it('tests the actual HTTP endpoint, stores usage and keeps logs private', async () => {
    const response = await http().post(`/api/v1/ai/providers/${id}/test`).set(auth()).expect(201);
    expect(response.body.data.success).toBe(true);
    expect(response.body.data.promptTokens).toBe(5);
    const logs = await http().get('/api/v1/ai/calls').set(auth()).expect(200);
    expect(logs.body.data.total).toBe(1);
    expect(logs.body.data.items[0].status).toBe('SUCCESS');
    expect(JSON.stringify(logs.body)).not.toContain(secret);
    const other = await http().get('/api/v1/ai/calls').set(auth(salesToken)).expect(200);
    expect(other.body.data.total).toBe(0);
  });
  it('retries rate limits and records the real number of attempts', async () => {
    mode = 'retry';
    calls = 0;
    const response = await http().post(`/api/v1/ai/providers/${id}/test`).set(auth()).expect(201);
    expect(response.body.data.success).toBe(true);
    expect(calls).toBe(2);
    expect(
      await context.dataSource
        .getRepository(AiCallLogEntity)
        .existsBy({ attempts: 2, status: 'SUCCESS' }),
    ).toBe(true);
    mode = 'success';
  });
  it('redacts provider failures and records timeouts without pretending success', async () => {
    mode = 'auth';
    const response = await http().post(`/api/v1/ai/providers/${id}/test`).set(auth()).expect(201);
    expect(response.body.data).toEqual({ success: false, errorCode: 'PROVIDER_AUTH' });
    expect(JSON.stringify(response.body)).not.toContain(secret);
    mode = 'timeout';
    const timeout = await http().post(`/api/v1/ai/providers/${id}/test`).set(auth()).expect(201);
    expect(timeout.body.data).toEqual({ success: false, errorCode: 'PROVIDER_TIMEOUT' });
    mode = 'success';
  });
  it('updates with version checks, preserves keys and serializes the default choice', async () => {
    const original = await context.dataSource
      .getRepository(AiProviderEntity)
      .findOneByOrFail({ id });
    await http()
      .put(`/api/v1/ai/providers/${id}`)
      .set(auth())
      .send({
        ...dto(),
        apiKey: undefined,
        expectedVersion: original.version,
        name: '修改后的服务商',
      })
      .expect(200);
    await http()
      .put(`/api/v1/ai/providers/${id}`)
      .set(auth())
      .send({ ...dto(), expectedVersion: original.version })
      .expect(409);
    await http().post(`/api/v1/ai/providers/${id}/default`).set(auth()).expect(201);
    const status = await http().get('/api/v1/ai/availability').set(auth(salesToken)).expect(200);
    expect(status.body.data.ready).toBe(true);
    expect(status.body.data).not.toHaveProperty('baseUrl');
    const latest = await context.dataSource.getRepository(AiProviderEntity).findOneByOrFail({ id });
    const disabled = await http()
      .put(`/api/v1/ai/providers/${id}`)
      .set(auth())
      .send({
        ...dto(),
        apiKey: undefined,
        clearKey: true,
        enabled: false,
        expectedVersion: latest.version,
      })
      .expect(200);
    expect(disabled.body.data.hasKey).toBe(false);
    expect(disabled.body.data.isDefault).toBe(false);
  });
});
