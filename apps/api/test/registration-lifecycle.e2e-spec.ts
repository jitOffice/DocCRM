import { createHash, createHmac, randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import request from 'supertest';
import { AuthService } from '../src/auth/auth.service';
import { EmailVerificationService } from '../src/auth/email-verification.service';
import { DepartmentEntity } from '../src/database/entities/department.entity';
import { OperationLogEntity } from '../src/database/entities/operation-log.entity';
import { RoleEntity } from '../src/database/entities/role.entity';
import { UserEntity } from '../src/database/entities/user.entity';
import { REDIS_CLIENT } from '../src/redis/redis.module';
import { createTestApp, type TestContext } from './test-app';

const INVITE = 'jitword168';
const PASSWORD = 'Lifecycle-Strong-123!';
const NEW_PASSWORD = 'Lifecycle-New-Strong-456!';
const PENDING_MESSAGE = '您的注册申请正在审核中，请耐心等待管理员审核。';
const APPROVED_MESSAGE = '该邮箱已注册，请直接登录。';
const REJECTED_MESSAGE = '该账号此前审核未通过，您可以重新提交注册申请。';

function fingerprint(): string {
  return randomUUID().replace(/-/g, '').slice(0, 32);
}

function newEmail(prefix: string): string {
  return `${prefix}-${randomUUID()}@example.com`;
}

describe('Registration lifecycle (real MySQL + Redis)', () => {
  let context: TestContext;
  let admin: UserEntity;
  let adminAuth: string;
  let department: DepartmentEntity;
  let sales: RoleEntity;
  let redis: Redis;

  const register = (
    email: string,
    verificationCode: string,
    options: {
      password?: string;
      invitationCode?: string;
      fingerprint?: string;
    } = {},
  ) =>
    request(context.app.getHttpServer()).post('/api/v1/auth/register').send({
      email,
      verificationCode,
      password: options.password ?? PASSWORD,
      invitationCode: options.invitationCode ?? INVITE,
      fingerprint: options.fingerprint ?? fingerprint(),
    });

  const precheck = (email: string, verificationCode: string) =>
    request(context.app.getHttpServer()).post('/api/v1/auth/registration/precheck').send({
      email,
      verificationCode,
      invitationCode: INVITE,
    });

  const adminReview = (id: string, action: string, body: Record<string, unknown> = {}) =>
    request(context.app.getHttpServer())
      .post(`/api/v1/admin/users/${id}/${action}`)
      .set('Authorization', adminAuth)
      .send(body);

  const userRepository = () => context.dataSource.getRepository(UserEntity);
  const logRepository = () => context.dataSource.getRepository(OperationLogEntity);

  async function seedCode(email: string, code: string): Promise<void> {
    const normalized = email.trim().toLowerCase();
    const config = context.app.get(ConfigService);
    const emailHash = createHash('sha256').update(normalized).digest('hex');
    const codeHash = createHmac('sha256', config.getOrThrow<string>('auth.refreshPepper'))
      .update('doccrm-email-verification:' + normalized + ':' + code)
      .digest('hex');

    await redis.set(
      'auth:email-verification:code:' + emailHash,
      codeHash,
      'EX',
      600,
    );
  }

  async function registerPending(email: string, code = '111111'): Promise<UserEntity> {
    await seedCode(email, code);
    await register(email, code).expect(200);
    return userRepository().findOneByOrFail({ email });
  }

  function clearInMemoryRateLimits(): void {
    const service = context.app.get(AuthService) as unknown as {
      registrationAttempts: Map<string, unknown>;
      precheckAttempts: Map<string, unknown>;
    };
    service.registrationAttempts.clear();
    service.precheckAttempts.clear();
  }

  beforeAll(async () => {
    context = await createTestApp({ realEmailVerification: true });
    redis = context.app.get<Redis>(REDIS_CLIENT);
    admin = await context.users.create({
      email: 'lifecycle-admin@example.com',
      displayName: '注册生命周期管理员',
      passwordHash: await context.passwords.hash(PASSWORD),
    });
    await context.rbacSeed.seedDefaults(admin.email);

    const login = await request(context.app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: admin.email, password: PASSWORD })
      .expect(200);
    adminAuth = `Bearer ${login.body.data.accessToken as string}`;

    const departmentRepository = context.dataSource.getRepository(DepartmentEntity);
    department = await departmentRepository.save(
      departmentRepository.create({
        code: 'LIFECYCLE',
        name: '注册生命周期测试部门',
        type: 'DEPARTMENT',
        status: 'ACTIVE',
        sortOrder: 0,
      }),
    );
    sales = await context.dataSource.getRepository(RoleEntity).findOneByOrFail({ code: 'SALES' });
  });

  afterAll(async () => {
    if (context) await context.app.close();
  });

  beforeEach(async () => {
    await context.redis.flushCurrentDatabase();
    clearInMemoryRateLimits();
  });

  it('creates a new email as PENDING with one submission audit event', async () => {
    const email = newEmail('new');
    await seedCode(email, '111111');

    const response = await register(email, '111111').expect(200);
    expect(response.body.data).toEqual({ registered: true, pendingApproval: true });

    const user = await userRepository().findOneByOrFail({ email });
    expect(user.status).toBe('PENDING');
    expect(user.registrationAttempt).toBe(1);
    expect(user.registrationSubmittedAt).toBeInstanceOf(Date);
    expect(
      await logRepository().countBy({
        resourceId: user.id,
        action: 'auth.register.succeeded',
      }),
    ).toBe(1);
  });

  it('rejects a duplicate application while the account is PENDING', async () => {
    const email = newEmail('pending');
    const user = await registerPending(email);

    await seedCode(email, '222222');
    const duplicate = await register(email, '222222').expect(409);
    expect(duplicate.body.message).toBe(PENDING_MESSAGE);

    expect(await userRepository().countBy({ email })).toBe(1);
    expect((await userRepository().findOneByOrFail({ id: user.id })).registrationAttempt).toBe(1);
    expect(
      await logRepository().countBy({
        resourceId: user.id,
        action: 'auth.register.succeeded',
      }),
    ).toBe(1);
  });

  it('rejects a duplicate application while the account is APPROVED', async () => {
    const email = newEmail('approved');
    const user = await registerPending(email);
    await adminReview(user.id, 'approve-registration', {
      primaryDepartmentId: department.id,
      roleIds: [sales.id],
    }).expect(200);

    await seedCode(email, '222222');
    const duplicate = await register(email, '222222').expect(409);
    expect(duplicate.body.message).toBe(APPROVED_MESSAGE);
    expect(await userRepository().countBy({ email })).toBe(1);
  });

  it('requires a valid invitation code, email code and unused code', async () => {
    const invalidInviteEmail = newEmail('invite');
    await seedCode(invalidInviteEmail, '111111');
    const invalidInvite = await register(invalidInviteEmail, '111111', {
      invitationCode: 'wrong-code',
    }).expect(400);
    expect(invalidInvite.body.message).toContain('邀请码');

    const wrongCodeEmail = newEmail('wrong-code');
    await seedCode(wrongCodeEmail, '111111');
    const wrongCode = await register(wrongCodeEmail, '999999').expect(400);
    expect(wrongCode.body.message).toContain('验证码不正确');
    expect(await userRepository().countBy({ email: wrongCodeEmail })).toBe(0);

    const expiredEmail = newEmail('expired-code');
    await seedCode(expiredEmail, '111111');
    const normalized = expiredEmail.trim().toLowerCase();
    const emailHash = createHash('sha256').update(normalized).digest('hex');
    await redis.pexpire('auth:email-verification:code:' + emailHash, 1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const expired = await register(expiredEmail, '111111').expect(400);
    expect(expired.body.message).toContain('已过期');
    expect(await userRepository().countBy({ email: expiredEmail })).toBe(0);

    const usedEmail = newEmail('used-code');
    await registerPending(usedEmail, '111111');
    const reused = await register(usedEmail, '111111').expect(400);
    expect(reused.body.message).toContain('已过期');
    expect(await userRepository().countBy({ email: usedEmail })).toBe(1);
  });

  it('reuses the rejected account, updates the password and returns it to PENDING', async () => {
    const email = newEmail('rejected');
    const fp = fingerprint();
    await seedCode(email, '111111');
    await register(email, '111111', { fingerprint: fp }).expect(200);
    const created = await userRepository().findOneByOrFail({ email });
    const originalHash = created.passwordHash;
    const originalAuthVersion = created.authVersion;

    const rejected = await adminReview(created.id, 'reject-registration', {
      reason: '资料不完整',
    }).expect(200);
    expect(rejected.body.data.status).toBe('REJECTED');

    await seedCode(email, '222222');
    const resubmitted = await register(email, '222222', {
      password: NEW_PASSWORD,
      fingerprint: fp,
    }).expect(200);
    expect(resubmitted.body.data).toEqual({
      registered: true,
      pendingApproval: true,
      resubmitted: true,
    });

    const reused = await userRepository().findOneByOrFail({ email });
    expect(await userRepository().countBy({ email })).toBe(1);
    expect(reused.id).toBe(created.id);
    expect(reused.status).toBe('PENDING');
    expect(reused.registrationAttempt).toBe(2);
    expect(reused.authVersion).toBeGreaterThan(originalAuthVersion);
    expect(reused.passwordHash).not.toBe(originalHash);

    await request(context.app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD })
      .expect(401);
    const pendingLogin = await request(context.app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: NEW_PASSWORD })
      .expect(403);
    expect(pendingLogin.body.message).toContain('等待管理员审核');

    const history = await request(context.app.getHttpServer())
      .get(`/api/v1/admin/users/${created.id}/registration-history`)
      .set('Authorization', adminAuth)
      .expect(200);
    expect(history.body.data.map((item: { action: string }) => item.action)).toEqual([
      'SUBMITTED',
      'REJECTED',
      'RESUBMITTED',
    ]);
    expect(history.body.data[1]).toMatchObject({
      action: 'REJECTED',
      attempt: 1,
      reason: '资料不完整',
      reviewer: expect.objectContaining({ id: admin.id }),
    });
    expect(history.body.data[2]).toMatchObject({ action: 'RESUBMITTED', attempt: 2 });

    await adminReview(created.id, 'approve-registration', {
      primaryDepartmentId: department.id,
      roleIds: [sales.id],
    }).expect(200);
    await request(context.app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: NEW_PASSWORD })
      .expect(200);
    await request(context.app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD })
      .expect(401);

    const afterApproval = await request(context.app.getHttpServer())
      .get(`/api/v1/admin/users/${created.id}/registration-history`)
      .set('Authorization', adminAuth)
      .expect(200);
    expect(afterApproval.body.data.map((item: { action: string }) => item.action)).toEqual([
      'SUBMITTED',
      'REJECTED',
      'RESUBMITTED',
      'APPROVED',
    ]);
  });

  it('keeps every rejection reason across repeated reject/resubmit cycles', async () => {
    const email = newEmail('repeat');
    const user = await registerPending(email);

    await adminReview(user.id, 'reject-registration', { reason: '第一次拒绝原因' }).expect(200);
    await seedCode(email, '222222');
    await register(email, '222222').expect(200);
    await adminReview(user.id, 'reject-registration', { reason: '第二次拒绝原因' }).expect(200);
    await seedCode(email, '333333');
    await register(email, '333333').expect(200);

    const current = await userRepository().findOneByOrFail({ id: user.id });
    expect(current.registrationAttempt).toBe(3);

    const history = await request(context.app.getHttpServer())
      .get(`/api/v1/admin/users/${user.id}/registration-history`)
      .set('Authorization', adminAuth)
      .expect(200);
    expect(history.body.data.map((item: { action: string }) => item.action)).toEqual([
      'SUBMITTED',
      'REJECTED',
      'RESUBMITTED',
      'REJECTED',
      'RESUBMITTED',
    ]);
    expect(
      history.body.data
        .filter((item: { reason: string | null }) => item.reason)
        .map((item: { reason: string }) => item.reason),
    ).toEqual(['第一次拒绝原因', '第二次拒绝原因']);
  });

  it('serializes concurrent resubmissions without duplicate users or applications', async () => {
    const email = newEmail('concurrent');
    const user = await registerPending(email);
    await adminReview(user.id, 'reject-registration', { reason: '并发测试' }).expect(200);

    const verification = context.app.get(EmailVerificationService);
    const spy = jest.spyOn(verification, 'verifyCode').mockResolvedValue(undefined);
    try {
      const responses = await Promise.all([
        register(email, '222222', { fingerprint: fingerprint() }),
        register(email, '222222', { fingerprint: fingerprint() }),
      ]);
      expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    } finally {
      spy.mockRestore();
    }

    expect(await userRepository().countBy({ email })).toBe(1);
    expect((await userRepository().findOneByOrFail({ id: user.id })).registrationAttempt).toBe(2);
    expect(
      await logRepository().countBy({
        resourceId: user.id,
        action: 'auth.register.resubmitted',
      }),
    ).toBe(1);
  });

  it('prechecks account state only after mailbox ownership is verified', async () => {
    const newEmailAddress = newEmail('precheck-new');
    await seedCode(newEmailAddress, '111111');
    const fresh = await precheck(newEmailAddress, '111111').expect(200);
    expect(fresh.body.data).toMatchObject({ state: 'NEW', canSubmit: true });

    const pendingEmail = newEmail('precheck-pending');
    await registerPending(pendingEmail);
    await seedCode(pendingEmail, '222222');
    const pending = await precheck(pendingEmail, '222222').expect(200);
    expect(pending.body.data).toMatchObject({
      state: 'PENDING',
      canSubmit: false,
      message: PENDING_MESSAGE,
    });

    const approvedEmail = newEmail('precheck-approved');
    const approvedUser = await registerPending(approvedEmail);
    await adminReview(approvedUser.id, 'approve-registration', {
      primaryDepartmentId: department.id,
      roleIds: [sales.id],
    }).expect(200);
    await seedCode(approvedEmail, '333333');
    const approved = await precheck(approvedEmail, '333333').expect(200);
    expect(approved.body.data).toMatchObject({
      state: 'APPROVED',
      canSubmit: false,
      message: APPROVED_MESSAGE,
    });

    const rejectedEmail = newEmail('precheck-rejected');
    const rejectedUser = await registerPending(rejectedEmail);
    await adminReview(rejectedUser.id, 'reject-registration', { reason: '资料缺失' }).expect(200);
    await seedCode(rejectedEmail, '444444');
    const rejected = await precheck(rejectedEmail, '444444').expect(200);
    expect(rejected.body.data).toMatchObject({
      state: 'REJECTED',
      canSubmit: true,
      message: REJECTED_MESSAGE,
    });

    const withoutCode = await precheck(rejectedEmail, '555555').expect(400);
    expect(withoutCode.body.message).toContain('验证码');
  });
});
