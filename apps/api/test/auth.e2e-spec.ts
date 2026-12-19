import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DepartmentEntity } from '../src/database/entities/department.entity';
import { RoleEntity } from '../src/database/entities/role.entity';
import { createTestApp, type TestContext } from './test-app';

const USER_EMAIL = 'm0-auth@doccrm.com';
const USER_PASSWORD = 'M0-Strong-Pass-123!';

function extractCookie(response: request.Response): string {
  const setCookie = response.headers['set-cookie'];
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;

  if (!raw) {
    throw new Error('Expected a Set-Cookie header');
  }

  return raw.split(';')[0];
}

describe('Auth API', () => {
  let context: TestContext;

  beforeAll(async () => {
    context = await createTestApp();
    await context.users.create({
      email: USER_EMAIL,
      passwordHash: await context.passwords.hash(USER_PASSWORD),
      displayName: 'M0 测试管理员',
    });
    await context.rbacSeed.seedDefaults(USER_EMAIL);
  });

  afterAll(async () => {
    await context.app.close();
  });

  beforeEach(async () => {
    await context.redis.flushCurrentDatabase();
  });

  it('logs in with a real Argon2id password and sets an HttpOnly refresh cookie', async () => {
    const response = await request(context.app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: USER_EMAIL, password: USER_PASSWORD })
      .expect(200);

    expect(response.body.code).toBe(0);
    expect(response.body.data.accessToken).toEqual(expect.any(String));
    expect(response.body.data.tokenType).toBe('Bearer');
    expect(response.body.data.expiresIn).toBe(900);
    expect(response.body.data.user.email).toBe(USER_EMAIL);

    const setCookie = response.headers['set-cookie'] as unknown as string[];
    expect(setCookie[0]).toContain('doccrm_refresh=');
    expect(setCookie[0]).toContain('HttpOnly');
    expect(setCookie[0]).toContain('SameSite=Lax');
    expect(setCookie[0]).toContain('Path=/api/v1/auth');
    expect(setCookie[0]).not.toContain('Domain=');
    expect(String(response.headers['cache-control'])).toContain('no-store');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('sends an email verification code and rejects invalid email addresses', async () => {
    const email = `email-code-${Date.now()}@doccrm.com`;
    const response = await request(context.app.getHttpServer())
      .post('/api/v1/auth/email-verification/send')
      .send({ email })
      .expect(200);

    expect(response.body.code).toBe(0);
    expect(response.body.data).toEqual({
      sent: true,
      expiresInSeconds: 600,
      resendAfterSeconds: 60,
    });

    const invalid = await request(context.app.getHttpServer())
      .post('/api/v1/auth/email-verification/send')
      .send({ email: 'not-an-email' })
      .expect(400);
    expect(invalid.body.code).toBe(40000);
  });

  it('creates an invite-only registration as pending approval and blocks login until review', async () => {
    const email = `self-register-${Date.now()}@doccrm.com`;
    const password = 'Registration-Strong-123!';
    const fingerprint = randomUUID().replace(/-/g, '').slice(0, 32);

    const response = await request(context.app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email,
        verificationCode: '123456',
        password,
        invitationCode: 'jitword168',
        fingerprint,
      })
      .expect(200);

    expect(response.body.code).toBe(0);
    expect(response.body.data).toEqual({
      registered: true,
      pendingApproval: true,
    });
    expect(response.headers['set-cookie']).toBeUndefined();

    const created = await context.users.findByEmailWithPassword(email);
    expect(created?.status).toBe('PENDING');
    expect(created?.displayName).toBe(email.split('@')[0]);

    const login = await request(context.app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(403);

    expect(login.body.code).toBe(40300);
    expect(login.body.message).toContain('等待管理员审核');
  });

  it('rejects an incorrect invite code and prevents the same browser fingerprint from registering twice', async () => {
    const fingerprint = randomUUID().replace(/-/g, '').slice(0, 32);
    const invalid = await request(context.app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: `wrong-invite-${Date.now()}@doccrm.com`,
        verificationCode: '123456',
        password: 'Registration-Strong-123!',
        invitationCode: 'wrong-code',
        fingerprint,
      })
      .expect(400);

    expect(invalid.body.message).toContain('邀请码');

    const firstEmail = `device-first-${Date.now()}@doccrm.com`;
    await request(context.app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: firstEmail,
        verificationCode: '123456',
        password: 'Registration-Strong-123!',
        invitationCode: 'jitword168',
        fingerprint,
      })
      .expect(200);

    const duplicate = await request(context.app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: `device-second-${Date.now()}@doccrm.com`,
        verificationCode: '123456',
        password: 'Registration-Strong-123!',
        invitationCode: 'jitword168',
        fingerprint,
      })
      .expect(409);

    expect(duplicate.body.message).toContain('浏览器设备');
  });

  it('requires a department and active role before an administrator can approve registration', async () => {
    const email = `approval-register-${Date.now()}@doccrm.com`;
    const password = 'Registration-Strong-123!';
    const fingerprint = randomUUID().replace(/-/g, '').slice(0, 32);

    await request(context.app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email,
        verificationCode: '123456',
        password,
        invitationCode: 'jitword168',
        fingerprint,
      })
      .expect(200);

    const registeredUser = await context.users.findByEmailWithPassword(email);
    const adminUser = await context.users.findByEmailWithPassword(USER_EMAIL);
    expect(registeredUser?.status).toBe('PENDING');
    expect(adminUser).toBeDefined();

    const adminLogin = await request(context.app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: USER_EMAIL, password: USER_PASSWORD })
      .expect(200);
    const authorization = `Bearer ${adminLogin.body.data.accessToken as string}`;

    const pendingUsers = await request(context.app.getHttpServer())
      .get('/api/v1/admin/users?status=PENDING&page=1&pageSize=20')
      .set('Authorization', authorization)
      .expect(200);
    expect(pendingUsers.body.data.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: registeredUser?.id, status: 'PENDING' }),
      ]),
    );

    const missingDepartment = await request(context.app.getHttpServer())
      .post(`/api/v1/admin/users/${registeredUser?.id}/approve-registration`)
      .set('Authorization', authorization)
      .expect(400);
    expect(missingDepartment.body.message).toContain('主部门');

    const departmentRepository = context.dataSource.getRepository(DepartmentEntity);
    const department = await departmentRepository.save(
      departmentRepository.create({
        parentId: null,
        name: '注册验收部门',
        code: `REG-${Date.now()}`,
        type: 'DEPARTMENT',
        description: '自助注册审批验收',
        sortOrder: 0,
        status: 'ACTIVE',
        leaderId: null,
      }),
    );
    const role = await context.dataSource.getRepository(RoleEntity).findOne({
      where: { code: 'SALES', status: 'ACTIVE' },
    });
    expect(role).toBeDefined();

    const approved = await request(context.app.getHttpServer())
      .post(`/api/v1/admin/users/${registeredUser?.id}/approve-registration`)
      .send({ primaryDepartmentId: department.id, roleIds: [role!.id] })
      .set('Authorization', authorization)
      .expect(200);
    expect(approved.body.data.status).toBe('ACTIVE');
    expect(approved.body.data.primaryDepartmentId).toBe(department.id);
    expect(approved.body.data.roles).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'SALES' })]),
    );

    const userLogin = await request(context.app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    expect(userLogin.body.data.user.status).toBe('ACTIVE');
  });

  it('allows an administrator to reject a registration and keeps the account disabled', async () => {
    const email = `rejected-register-${Date.now()}@doccrm.com`;
    const password = 'Registration-Strong-123!';

    await request(context.app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email,
        verificationCode: '123456',
        password,
        invitationCode: 'jitword168',
        fingerprint: randomUUID().replace(/-/g, '').slice(0, 32),
      })
      .expect(200);

    const registeredUser = await context.users.findByEmailWithPassword(email);
    expect(registeredUser?.status).toBe('PENDING');

    const adminLogin = await request(context.app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: USER_EMAIL, password: USER_PASSWORD })
      .expect(200);

    const rejected = await request(context.app.getHttpServer())
      .post(`/api/v1/admin/users/${registeredUser?.id}/reject-registration`)
      .set('Authorization', `Bearer ${adminLogin.body.data.accessToken as string}`)
      .expect(200);

    expect(rejected.body.data.status).toBe('REJECTED');

    await request(context.app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(401);
  });

  it('rejects a cross-site refresh attempt even when the cookie is present', async () => {
    const agent = request.agent(context.app.getHttpServer());
    await agent
      .post('/api/v1/auth/login')
      .send({ email: USER_EMAIL, password: USER_PASSWORD })
      .expect(200);

    const blocked = await agent
      .post('/api/v1/auth/refresh')
      .set('Origin', 'https://evil.example')
      .expect(403);

    expect(blocked.body.code).toBe(40300);
    expect(blocked.body.message).toBe('请求来源不受信任');

    const blockedWithoutOrigin = await agent
      .post('/api/v1/auth/refresh')
      .set('Sec-Fetch-Site', 'cross-site')
      .expect(403);

    expect(blockedWithoutOrigin.body.code).toBe(40300);

    const allowed = await agent
      .post('/api/v1/auth/refresh')
      .set('Origin', 'http://127.0.0.1:5173')
      .expect(200);

    expect(allowed.body.code).toBe(0);
  });

  it('does not reflect untrusted origins in CORS preflight responses', async () => {
    const allowed = await request(context.app.getHttpServer())
      .options('/api/v1/auth/refresh')
      .set('Origin', 'http://127.0.0.1:5173')
      .set('Access-Control-Request-Method', 'POST')
      .expect(204);

    expect(allowed.headers['access-control-allow-origin']).toBe('http://127.0.0.1:5173');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const blocked = await request(context.app.getHttpServer())
      .options('/api/v1/auth/refresh')
      .set('Origin', 'https://evil.example')
      .set('Access-Control-Request-Method', 'POST')
      .expect(204);

    expect(blocked.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('returns the current user for a valid access token', async () => {
    const agent = request.agent(context.app.getHttpServer());
    const login = await agent
      .post('/api/v1/auth/login')
      .send({ email: USER_EMAIL, password: USER_PASSWORD })
      .expect(200);

    const response = await request(context.app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${login.body.data.accessToken}`)
      .expect(200);

    expect(response.body.data.email).toBe(USER_EMAIL);
  });

  it('echoes a safe incoming trace id and generates one otherwise', async () => {
    const withTrace = await request(context.app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('x-trace-id', 'm0-trace-12345678')
      .expect(401);

    expect(withTrace.body.traceId).toBe('m0-trace-12345678');
    expect(withTrace.body.code).toBe(40100);
    expect(withTrace.body.data).toBeNull();

    const generated = await request(context.app.getHttpServer()).get('/api/v1/auth/me').expect(401);

    expect(generated.body.traceId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('returns a unified error for missing authentication', async () => {
    const response = await request(context.app.getHttpServer()).get('/api/v1/auth/me').expect(401);

    expect(response.body).toEqual(
      expect.objectContaining({
        code: 40100,
        message: '请先登录',
        data: null,
      }),
    );
    expect(JSON.stringify(response.body)).not.toContain('stack');
  });

  it('rejects invalid DTO fields and unknown properties', async () => {
    const response = await request(context.app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'invalid', password: 'short', role: 'admin' })
      .expect(400);

    expect(response.body.code).toBe(40000);
    expect(response.body.message).toContain('邮箱');
    expect(response.body.message).toContain('密码');
    expect(response.body.message).toContain('role');
  });

  it('rejects a wrong password without revealing whether the user exists', async () => {
    const response = await request(context.app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: USER_EMAIL, password: 'wrong-password-123' })
      .expect(401);

    expect(response.body.code).toBe(40100);
    expect(response.body.message).toBe('邮箱或密码错误');
  });

  it('rate limits repeated login failures', async () => {
    const email = `rate-limit-${Date.now()}@doccrm.com`;

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await request(context.app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email, password: 'wrong-password-123' })
        .expect(401);
    }

    const blocked = await request(context.app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'wrong-password-123' })
      .expect(429);

    expect(blocked.body.code).toBe(42900);
    expect(blocked.body.message).toContain('频繁');
  });

  it('rotates refresh tokens and revokes the family when an old token is replayed', async () => {
    const agent = request.agent(context.app.getHttpServer());
    const login = await agent
      .post('/api/v1/auth/login')
      .send({ email: USER_EMAIL, password: USER_PASSWORD })
      .expect(200);
    const oldCookie = extractCookie(login);

    const refreshed = await agent.post('/api/v1/auth/refresh').expect(200);
    expect(refreshed.body.code).toBe(0);
    expect(refreshed.body.data.accessToken).not.toBe(login.body.data.accessToken);

    const replay = await request(context.app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', oldCookie)
      .expect(401);

    expect(replay.body.code).toBe(40100);

    await agent.post('/api/v1/auth/refresh').expect(401);
  });

  it('rejects refresh without a refresh cookie', async () => {
    const response = await request(context.app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .expect(401);

    expect(response.body.code).toBe(40100);
  });

  it('logs out, clears the cookie, revokes refresh sessions and denylists the access token', async () => {
    const agent = request.agent(context.app.getHttpServer());
    const login = await agent
      .post('/api/v1/auth/login')
      .send({ email: USER_EMAIL, password: USER_PASSWORD })
      .expect(200);

    const token = login.body.data.accessToken as string;

    const logout = await agent
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(logout.body.code).toBe(0);
    expect(logout.body.data.revokedSessions).toBeGreaterThanOrEqual(1);
    expect(String(logout.headers['set-cookie'])).toContain('doccrm_refresh=');

    await request(context.app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);

    await agent.post('/api/v1/auth/refresh').expect(401);
  });
});
