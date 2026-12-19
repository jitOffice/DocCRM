import request from 'supertest';
import { createTestApp, closeTestApp, type TestContext } from './test-app';
import { seedCrm } from '../src/database/seeds/seed-crm';
import { RoleEntity } from '../src/database/entities/role.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { OperationLogEntity } from '../src/database/entities/operation-log.entity';
import { BusinessDocumentBindingEntity } from '../src/documents/business-document-binding.entity';
import { JitwordSessionEntity } from '../src/jitword/jitword-session.entity';
import { JitwordClient } from '../src/jitword/jitword.client';
import { JitwordSessionService } from '../src/jitword/jitword-session.service';

const ADMIN_EMAIL = 'm1g-admin@doccrm.com';
const ADMIN_PASSWORD = 'M1G-Admin-Pass-123!';
const SALES_PASSWORD = 'M1G-Sales-Pass-123!';

describe('M1-G business document bindings', () => {
  let context: TestContext;
  let salesId: string;
  let salesToken: string;
  let outsiderToken: string;
  let customerId: string;
  let ticketCounter = 0;
  const fakeJitwordClient = {
    canRevokeSessions: () => true,
    status: () => ({
      status: 'READY_FOR_LIVE_TEST',
      missingEnvironmentVariables: [],
      sdkChannel: 'v1',
      liveIntegrationVerified: false,
      ticketIssuanceEnabled: true,
      pending: [],
    }),
    issueTicket: jest.fn(async () => ({
      ticket: 'm1g-test-ticket',
      jti: 'm1g-test-jti-' + ++ticketCounter,
      expiresIn: 60,
      sessionExpiresAt: new Date(Date.now() + 900_000).toISOString(),
    })),
    revokeSession: jest.fn(async () => undefined),
  } as unknown as Partial<JitwordClient>;

  const http = () => request(context.app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function login(email: string, password: string): Promise<string> {
    const response = await http().post('/api/v1/auth/login').send({ email, password }).expect(200);
    return response.body.data.accessToken as string;
  }

  async function createSalesUser(username: string, email: string) {
    const user = await context.users.create({
      username,
      email,
      displayName: username,
      passwordHash: await context.passwords.hash(SALES_PASSWORD),
    });
    const role = await context.dataSource
      .getRepository(RoleEntity)
      .findOneByOrFail({ code: 'SALES' });
    await context.dataSource.getRepository(UserRoleEntity).insert({
      userId: user.id,
      roleId: role.id,
      assignedBy: null,
    });
    return user;
  }

  beforeAll(async () => {
    context = await createTestApp({ jitwordClient: fakeJitwordClient });
    const admin = await context.users.create({
      username: 'm1g_admin',
      email: ADMIN_EMAIL,
      displayName: 'M1-G 测试管理员',
      passwordHash: await context.passwords.hash(ADMIN_PASSWORD),
    });
    await context.rbacSeed.seedDefaults(ADMIN_EMAIL);
    await seedCrm(context.dataSource);

    const sales = await createSalesUser('m1g_sales_owner', 'm1g-sales@doccrm.com');
    const outsider = await createSalesUser('m1g_sales_outsider', 'm1g-outsider@doccrm.com');
    salesId = sales.id;
    salesToken = await login('m1g-sales@doccrm.com', SALES_PASSWORD);
    outsiderToken = await login('m1g-outsider@doccrm.com', SALES_PASSWORD);

    const customer = await http()
      .post('/api/v1/customers')
      .set(auth(salesToken))
      .send({
        name: 'M1-G 文档绑定测试客户',
        customerType: 'ENTERPRISE',
        status: 'PROSPECT',
        ownerId: salesId,
      })
      .expect(201);
    customerId = customer.body.data.id as string;
    expect(admin.id).toBeTruthy();
    expect(outsider.id).not.toBe(sales.id);
  });

  afterAll(async () => {
    if (context) await closeTestApp(context);
  });

  it('binds an existing JitWord document, updates metadata with optimistic locking and archives without deleting it', async () => {
    const created = await http()
      .post('/api/v1/documents/bindings')
      .set(auth(salesToken))
      .send({
        businessType: 'customer',
        businessId: customerId,
        docId: 'jitword-existing-customer-001',
        name: '客户访谈纪要',
        category: 'CUSTOMER_INTERVIEW',
        description: '由业务人员在 JitWord 中提前创建',
      })
      .expect(201);

    const bindingId = created.body.data.id as string;
    const originalUpdatedAt = created.body.data.updatedAt as string;
    expect(created.body.data.status).toBe('ACTIVE');
    expect(created.body.data.docId).toBe('jitword-existing-customer-001');

    const list = await http()
      .get('/api/v1/documents/bindings')
      .query({ businessType: 'customer', businessId: customerId })
      .set(auth(salesToken))
      .expect(200);
    expect(list.body.data.total).toBe(1);
    expect(list.body.data.items[0].id).toBe(bindingId);

    await new Promise((resolve) => setTimeout(resolve, 10));
    const updated = await http()
      .patch('/api/v1/documents/bindings/' + bindingId)
      .set(auth(salesToken))
      .send({ expectedUpdatedAt: originalUpdatedAt, name: '客户访谈纪要（已核对）' })
      .expect(200);
    expect(updated.body.data.name).toBe('客户访谈纪要（已核对）');

    await http()
      .patch('/api/v1/documents/bindings/' + bindingId)
      .set(auth(salesToken))
      .send({ expectedUpdatedAt: originalUpdatedAt, name: '过期版本更新' })
      .expect(409);

    const issued = await http()
      .post('/api/v1/documents/bindings/' + bindingId + '/session')
      .set(auth(salesToken))
      .set('Origin', 'http://127.0.0.1:5173')
      .expect(200);
    const sessionId = issued.body.data.sessionId as string;
    expect(issued.body.data).toEqual(
      expect.objectContaining({
        ticket: 'm1g-test-ticket',
        permission: 'EDIT',
        expiresIn: expect.any(Number),
      }),
    );
    // The provider TTL is reduced by time spent validating the issued session.
    expect(Number.isInteger(issued.body.data.expiresIn)).toBe(true);
    expect(issued.body.data.expiresIn).toBeGreaterThan(0);
    expect(issued.body.data.expiresIn).toBeLessThanOrEqual(60);
    expect(issued.body.data).not.toHaveProperty('jti');
    const storedSession = await context.dataSource
      .getRepository(JitwordSessionEntity)
      .findOneByOrFail({ id: sessionId });
    expect(storedSession).toEqual(
      expect.objectContaining({
        jti: 'm1g-test-jti-1',
        actorId: salesId,
        docId: 'jitword-existing-customer-001',
        status: 'ACTIVE',
        permission: 'EDIT',
      }),
    );
    expect(Object.prototype.hasOwnProperty.call(storedSession, 'ticket')).toBe(false);
    expect(storedSession.expiresAt.getTime()).toBeGreaterThan(Date.now() + 14 * 60 * 1000);

    const secondSession = await http()
      .post('/api/v1/documents/bindings/' + bindingId + '/session')
      .set(auth(salesToken))
      .set('Origin', 'http://127.0.0.1:5173')
      .expect(200);
    const secondSessionId = secondSession.body.data.sessionId as string;
    const closed = await http()
      .post('/api/v1/documents/bindings/' + bindingId + '/session/' + secondSessionId + '/revoke')
      .set(auth(salesToken))
      .expect(200);
    expect(['REVOKE_PENDING', 'REVOKED']).toContain(closed.body.data.status);

    let closedSession: JitwordSessionEntity | null = null;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      closedSession = await context.dataSource
        .getRepository(JitwordSessionEntity)
        .findOneBy({ id: secondSessionId });
      if (closedSession?.status === 'REVOKED') break;
    }
    expect(closedSession?.status).toBe('REVOKED');
    expect(fakeJitwordClient.revokeSession).toHaveBeenCalledWith('m1g-test-jti-2');

    await http()
      .post('/api/v1/documents/bindings/' + bindingId + '/archive')
      .set(auth(salesToken))
      .expect(201);

    let revokedSession: JitwordSessionEntity | null = null;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      revokedSession = await context.dataSource
        .getRepository(JitwordSessionEntity)
        .findOneBy({ id: sessionId });
      if (revokedSession?.status === 'REVOKED') break;
    }
    expect(revokedSession?.status).toBe('REVOKED');
    expect(fakeJitwordClient.revokeSession).toHaveBeenCalledWith('m1g-test-jti-1');

    const afterArchive = await http()
      .get('/api/v1/documents/bindings')
      .query({ businessType: 'customer', businessId: customerId })
      .set(auth(salesToken))
      .expect(200);
    expect(afterArchive.body.data.total).toBe(0);

    const archived = await context.dataSource
      .getRepository(BusinessDocumentBindingEntity)
      .findOneBy({ id: bindingId });
    expect(archived).toEqual(expect.objectContaining({ status: 'ARCHIVED' }));

    await http()
      .post('/api/v1/documents/bindings')
      .set(auth(salesToken))
      .send({
        businessType: 'customer',
        businessId: customerId,
        docId: 'jitword-existing-customer-001',
        name: '尝试重复绑定',
        category: 'OTHER',
      })
      .expect(409);

    const audits = await context.dataSource.getRepository(OperationLogEntity).find({
      where: { resourceId: bindingId },
    });
    expect(audits.map((entry) => entry.action)).toEqual(
      expect.arrayContaining([
        'document.binding.created',
        'document.binding.updated',
        'document.binding.archived',
      ]),
    );
  });

  it('revokes the remote session when the CRM session TTL expires', async () => {
    const created = await http()
      .post('/api/v1/documents/bindings')
      .set(auth(salesToken))
      .send({
        businessType: 'customer',
        businessId: customerId,
        docId: 'jitword-expiry-test-001',
        name: '会话到期撤销测试',
        category: 'CUSTOMER_INTERVIEW',
      })
      .expect(201);
    const bindingId = created.body.data.id as string;
    const issued = await http()
      .post('/api/v1/documents/bindings/' + bindingId + '/session')
      .set(auth(salesToken))
      .set('Origin', 'http://127.0.0.1:5173')
      .expect(200);
    const sessionId = issued.body.data.sessionId as string;
    const repository = context.dataSource.getRepository(JitwordSessionEntity);
    await repository.update({ id: sessionId }, { expiresAt: new Date(Date.now() - 1000) });

    await context.app.get(JitwordSessionService).processExpiry(sessionId);

    let session: JitwordSessionEntity | null = null;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      session = await repository.findOneBy({ id: sessionId });
      if (session?.status === 'REVOKED') break;
    }
    expect(session?.status).toBe('REVOKED');
    expect(fakeJitwordClient.revokeSession).toHaveBeenCalledWith('m1g-test-jti-3');
  });

  it('does not reactivate a ticket when document access is revoked while ticket issuance is in flight', async () => {
    const created = await http()
      .post('/api/v1/documents/bindings')
      .set(auth(salesToken))
      .send({
        businessType: 'customer',
        businessId: customerId,
        docId: 'jitword-race-issue-001',
        name: '签票竞态测试文档',
        category: 'CUSTOMER_INTERVIEW',
      })
      .expect(201);
    const bindingId = created.body.data.id as string;

    let resolveTicket!: (value: {
      ticket: string;
      jti: string;
      expiresIn: number;
      sessionExpiresAt: string;
    }) => void;
    let signalStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      signalStarted = resolve;
    });
    const deferredTicket = new Promise<{
      ticket: string;
      jti: string;
      expiresIn: number;
      sessionExpiresAt: string;
    }>((resolve) => {
      resolveTicket = resolve;
    });
    const issueTicketMock = fakeJitwordClient.issueTicket as jest.Mock;
    issueTicketMock.mockImplementationOnce(async () => {
      signalStarted();
      return deferredTicket;
    });

    const issuingResponse = http()
      .post('/api/v1/documents/bindings/' + bindingId + '/session')
      .set(auth(salesToken))
      .set('Origin', 'http://127.0.0.1:5173')
      .then((response) => response);

    await started;
    await http()
      .post('/api/v1/documents/bindings/' + bindingId + '/archive')
      .set(auth(salesToken))
      .expect(201);

    resolveTicket({
      ticket: 'must-not-be-returned',
      jti: 'm1g-race-jti-1',
      expiresIn: 60,
      sessionExpiresAt: new Date(Date.now() + 900_000).toISOString(),
    });

    const response = await issuingResponse;
    expect(response.status).toBe(409);
    expect(JSON.stringify(response.body)).not.toContain('must-not-be-returned');

    let session: JitwordSessionEntity | null = null;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      session = await context.dataSource
        .getRepository(JitwordSessionEntity)
        .findOneBy({ bindingId });
      if (session?.status === 'REVOKED') break;
    }
    expect(session?.status).toBe('REVOKED');
    expect(fakeJitwordClient.revokeSession).toHaveBeenCalledWith('m1g-race-jti-1');
  });

  it('enforces the parent CRM record data scope for both listing and binding', async () => {
    await http()
      .get('/api/v1/documents/bindings')
      .query({ businessType: 'customer', businessId: customerId })
      .set(auth(outsiderToken))
      .expect(404);

    await http()
      .post('/api/v1/documents/bindings')
      .set(auth(outsiderToken))
      .send({
        businessType: 'customer',
        businessId: customerId,
        docId: 'jitword-outsider-attempt',
        name: '越权绑定',
        category: 'OTHER',
      })
      .expect(404);

    const rows = await context.dataSource
      .getRepository(BusinessDocumentBindingEntity)
      .find({ where: { docId: 'jitword-outsider-attempt' } });
    expect(rows).toHaveLength(0);
  });

  it('rejects malformed identifiers and control characters', async () => {
    await http()
      .post('/api/v1/documents/bindings')
      .set(auth(salesToken))
      .send({
        businessType: 'customer',
        businessId: customerId,
        docId: 'bad\u0000doc-id',
        name: '无效文档 ID',
        category: 'OTHER',
      })
      .expect(400);
  });
});
