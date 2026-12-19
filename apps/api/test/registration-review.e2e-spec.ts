import Redis from 'ioredis';
import { REDIS_CLIENT } from '../src/redis/redis.module';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createTestApp, type TestContext } from './test-app';
import { DepartmentEntity } from '../src/database/entities/department.entity';
import { UserEntity } from '../src/database/entities/user.entity';
import { RoleEntity } from '../src/database/entities/role.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { RolePermissionEntity } from '../src/database/entities/role-permission.entity';
import { PermissionEntity } from '../src/database/entities/permission.entity';
import { OperationLogEntity } from '../src/database/entities/operation-log.entity';
import { AuditService } from '../src/logging/audit.service';
import { REGISTRATION_ADMIN_PERMISSIONS } from '../src/rbac/rbac.constants';

describe('Registration review (real MySQL)', () => {
  let context: TestContext, admin: UserEntity, auth: string, ordinaryAuth: string;
  let department: DepartmentEntity, disabledDepartment: DepartmentEntity;
  let sales: RoleEntity, disabledRole: RoleEntity, systemRole: RoleEntity;
  const password = 'Review-Test-Strong-123!';
  const post = (id: string, action = 'approve-registration', token = auth) =>
    request(context.app.getHttpServer())
      .post(`/api/v1/admin/users/${id}/${action}`)
      .set('Authorization', token);
  const payload = () => ({ primaryDepartmentId: department.id, roleIds: [sales.id] });
  async function pending() {
    // Persist real pending accounts independently of the public registration rate limit.
    // The auth suite separately exercises the complete invite/verification registration route.
    const user = await context.users.create({
      email: 'review-' + randomUUID() + '@example.com',
      passwordHash: admin.passwordHash,
      displayName: '审核测试申请人',
    });
    await context.dataSource.getRepository(UserEntity).update(user.id, { status: 'PENDING' });
    return (await context.users.findById(user.id))!;
  }

  beforeAll(async () => {
    context = await createTestApp();
    admin = await context.users.create({
      email: 'review-admin@example.com',
      displayName: '审核管理员',
      passwordHash: await context.passwords.hash(password),
    });
    await context.rbacSeed.seedDefaults(admin.email);
    const roles = context.dataSource.getRepository(RoleEntity);
    sales = await roles.findOneByOrFail({ code: 'SALES' });
    systemRole = await roles.findOneByOrFail({ code: 'SYS_ADMIN' });
    disabledRole = await roles.save(
      roles.create({
        code: 'REVIEW_DISABLED_TEST',
        name: '停用测试角色',
        status: 'DISABLED',
        isSystem: false,
      }),
    );
    const departments = context.dataSource.getRepository(DepartmentEntity);
    department = await departments.save(
      departments.create({
        code: 'REVIEW',
        name: '审核测试部门',
        type: 'DEPARTMENT',
        status: 'ACTIVE',
        sortOrder: 0,
      }),
    );
    disabledDepartment = await departments.save(
      departments.create({
        code: 'REVIEW_DISABLED',
        name: '停用部门',
        type: 'DEPARTMENT',
        status: 'DISABLED',
        sortOrder: 0,
      }),
    );
    const ordinary = await context.users.create({
      email: 'review-ordinary@example.com',
      displayName: '普通管理员',
      passwordHash: await context.passwords.hash(password),
    });
    await context.dataSource
      .getRepository(UserRoleEntity)
      .insert({ userId: ordinary.id, roleId: sales.id });
    // Even possession of every user-management permission must not bypass actual role checks.
    for (const code of REGISTRATION_ADMIN_PERMISSIONS) {
      const p = await context.dataSource.getRepository(PermissionEntity).findOneByOrFail({ code });
      await context.dataSource
        .getRepository(RolePermissionEntity)
        .createQueryBuilder()
        .insert()
        .values({ roleId: sales.id, permissionId: p.id })
        .orIgnore()
        .execute();
    }
    for (const [email, target] of [
      [admin.email, 'admin'],
      [ordinary.email, 'ordinary'],
    ]) {
      const result = await request(context.app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email, password })
        .expect(200);
      if (target === 'admin') auth = `Bearer ${result.body.data.accessToken}`;
      else ordinaryAuth = `Bearer ${result.body.data.accessToken}`;
    }
  });
  afterAll(async () => {
    if (context) await context.app.close();
  });

  it('synchronizes missing existing SYS_ADMIN grants idempotently and keeps ordinary grants unchanged', async () => {
    const repository = context.dataSource.getRepository(RolePermissionEntity);
    const p = await context.dataSource
      .getRepository(PermissionEntity)
      .findOneByOrFail({ code: 'system:role:assign' });
    await repository.delete({ roleId: systemRole.id, permissionId: p.id });
    const ordinaryBefore = await repository.count({ where: { roleId: sales.id } });
    await context.rbacSeed.syncRegistrationAdminPermissions();
    const count = await repository.count({ where: { roleId: systemRole.id } });
    await context.rbacSeed.syncRegistrationAdminPermissions();
    expect(await repository.count({ where: { roleId: systemRole.id } })).toBe(count);
    expect(await repository.count({ where: { roleId: sales.id } })).toBe(ordinaryBefore);
    expect(await context.permissions.getPermissionCodes(admin.id)).toEqual(
      expect.arrayContaining(REGISTRATION_ADMIN_PERMISSIONS),
    );
  });
  it('SYS_ADMIN lists pending users with registration time and accurate total', async () => {
    const user = await pending();
    const response = await request(context.app.getHttpServer())
      .get('/api/v1/admin/users?status=PENDING&pageSize=100')
      .set('Authorization', auth)
      .expect(200);
    expect(response.body.data.items).toContainEqual(
      expect.objectContaining({ id: user.id, createdAt: expect.any(String), status: 'PENDING' }),
    );
    expect(response.body.data.total).toBe(
      await context.dataSource.getRepository(UserEntity).countBy({ status: 'PENDING' }),
    );
  });
  it.each(['approve-registration', 'reject-registration'])(
    'unauthenticated %s returns 401',
    async (action) => {
      const user = await pending();
      await request(context.app.getHttpServer())
        .post(`/api/v1/admin/users/${user.id}/${action}`)
        .send(action === 'reject-registration' ? {} : payload())
        .expect(401);
    },
  );
  it.each(['approve-registration', 'reject-registration'])(
    'ordinary user-management role cannot %s',
    async (action) => {
      const user = await pending();
      await post(user.id, action, ordinaryAuth)
        .send(action === 'reject-registration' ? {} : payload())
        .expect(403);
      expect((await context.users.findById(user.id))?.status).toBe('PENDING');
    },
  );
  it.each([
    'missing department',
    'unknown department',
    'disabled department',
    'missing roles',
    'unknown role',
    'disabled role',
    'mixed disabled role',
    'duplicate roles',
    'SYS_ADMIN',
  ])('rejects %s without partial changes', async (failure) => {
    const user = await pending();
    const body: Record<string, unknown> = payload();
    if (failure === 'missing department') delete body.primaryDepartmentId;
    if (failure === 'unknown department') body.primaryDepartmentId = randomUUID();
    if (failure === 'disabled department') body.primaryDepartmentId = disabledDepartment.id;
    if (failure === 'missing roles') body.roleIds = [];
    if (failure === 'unknown role') body.roleIds = [randomUUID()];
    if (failure === 'disabled role') body.roleIds = [disabledRole.id];
    if (failure === 'mixed disabled role') body.roleIds = [sales.id, disabledRole.id];
    if (failure === 'duplicate roles') body.roleIds = [sales.id, sales.id];
    if (failure === 'SYS_ADMIN') body.roleIds = [systemRole.id];
    await post(user.id).send(body).expect(400);
    const unchanged = await context.dataSource
      .getRepository(UserEntity)
      .findOneByOrFail({ id: user.id });
    expect(unchanged.status).toBe('PENDING');
    expect(unchanged.primaryDepartmentId).toBeNull();
    expect(
      await context.dataSource.getRepository(UserRoleEntity).countBy({ userId: user.id }),
    ).toBe(0);
  });
  it('approves atomically, records reviewer/time/department/roles, and permits login', async () => {
    const user = await pending();
    await request(context.app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: user.email, password })
      .expect(403);
    const response = await post(user.id).send(payload()).expect(200);
    expect(response.body.data).toMatchObject({
      status: 'ACTIVE',
      primaryDepartmentId: department.id,
      roles: [expect.objectContaining({ id: sales.id })],
    });
    const audit = await context.dataSource
      .getRepository(OperationLogEntity)
      .findOneByOrFail({ resourceId: user.id, action: 'system.user.registration.approved' });
    expect(audit.userId).toBe(admin.id);
    expect(audit.createdAt).toBeInstanceOf(Date);
    expect(audit.metadata).toMatchObject({
      status: 'ACTIVE',
      departmentId: department.id,
      roleCodes: ['SALES'],
    });
    expect(JSON.stringify(audit)).not.toMatch(/password|verificationCode|123456/);
    await request(context.app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: user.email, password })
      .expect(200);
    await post(user.id).send(payload()).expect(409);
    await post(user.id, 'reject-registration').expect(409);
  });
  it('rejects with durable REJECTED status, audits and blocks login/enable/re-review', async () => {
    const user = await pending();
    const response = await post(user.id, 'reject-registration').expect(200);
    expect(response.body.data.status).toBe('REJECTED');
    await request(context.app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: user.email, password })
      .expect(401);
    await post(user.id, 'enable').expect(409);
    await post(user.id).send(payload()).expect(409);
    await post(user.id, 'reject-registration').expect(409);
    expect(
      await context.dataSource
        .getRepository(OperationLogEntity)
        .countBy({ resourceId: user.id, action: 'system.user.registration.rejected' }),
    ).toBe(1);
  });
  it('blocks pending enable/disable bypass and assigning SYS_ADMIN through normal roles endpoint', async () => {
    const user = await pending();
    await post(user.id, 'enable').expect(409);
    await post(user.id, 'disable').expect(409);
    await post(user.id, 'roles')
      .send({ roleIds: [systemRole.id] })
      .expect(400);
  });
  it.each(['approve', 'reject'])(
    'rolls back %s when audit fails and permits safe retry',
    async (action) => {
      const user = await pending();
      const spy = jest
        .spyOn(context.app.get(AuditService), 'record')
        .mockRejectedValueOnce(new Error('injected audit failure'));
      try {
        await post(user.id, action === 'approve' ? 'approve-registration' : 'reject-registration')
          .send(action === 'approve' ? payload() : {})
          .expect(500);
      } finally {
        spy.mockRestore();
      }
      const unchanged = await context.dataSource
        .getRepository(UserEntity)
        .findOneByOrFail({ id: user.id });
      expect(unchanged).toMatchObject({
        status: 'PENDING',
        primaryDepartmentId: null,
        authVersion: user.authVersion,
      });
      expect(
        await context.dataSource.getRepository(UserRoleEntity).countBy({ userId: user.id }),
      ).toBe(0);
      await post(user.id, action === 'approve' ? 'approve-registration' : 'reject-registration')
        .send(action === 'approve' ? payload() : {})
        .expect(200);
    },
  );
  it('serializes simultaneous approve/reject and creates one decision audit', async () => {
    const user = await pending();
    const results = await Promise.all([
      post(user.id).send(payload()),
      post(user.id, 'reject-registration'),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const rows = await context.dataSource
      .getRepository(OperationLogEntity)
      .findBy({ resourceId: user.id });
    expect(rows.filter((r) => r.action.startsWith('system.user.registration.'))).toHaveLength(1);
  });
  it('preserves ordinary user edit, role replacement and enable/disable', async () => {
    const user = await pending();
    await post(user.id).send(payload()).expect(200);
    await request(context.app.getHttpServer())
      .patch(`/api/v1/admin/users/${user.id}`)
      .set('Authorization', auth)
      .send({ displayName: '更新姓名' })
      .expect(200);
    await post(user.id, 'roles')
      .send({ roleIds: [sales.id] })
      .expect(200);
    await post(user.id, 'disable').expect(200);
    const enabled = await post(user.id, 'enable').expect(200);
    expect(enabled.body.data.displayName).toBe('更新姓名');
    expect(enabled.body.data.status).toBe('ACTIVE');
  });
  it('real Redis enforces a 60 second cooldown and 10 minute code TTL', async () => {
    const email = randomUUID(),
      ip = randomUUID();
    expect(await context.redis.issueEmailVerificationCode(email, ip, 'hash')).toBe('issued');
    expect(await context.redis.issueEmailVerificationCode(email, ip, 'hash')).toBe('cooldown');
    const client = context.app.get<Redis>(REDIS_CLIENT);
    expect(await client.ttl('auth:email-verification:cooldown:' + email)).toBeGreaterThanOrEqual(
      59,
    );
    expect(await client.ttl('auth:email-verification:code:' + email)).toBeGreaterThanOrEqual(599);
    expect(await context.redis.consumeEmailVerificationCode(email, 'hash')).toBe('verified');
    expect(await context.redis.consumeEmailVerificationCode(email, 'hash')).toBe('expired');
  });
  it('real Redis restricts an IP to ten sends in fifteen minutes', async () => {
    const ip = randomUUID();
    for (let i = 0; i < 10; i++)
      expect(await context.redis.issueEmailVerificationCode(randomUUID(), ip, 'hash')).toBe(
        'issued',
      );
    expect(await context.redis.issueEmailVerificationCode(randomUUID(), ip, 'hash')).toBe(
      'rate_limited',
    );
    expect(
      await context.app.get<Redis>(REDIS_CLIENT).ttl('auth:email-verification:ip:' + ip),
    ).toBeGreaterThanOrEqual(899);
  });
  it('real Redis invalidates after five wrong codes, and clears unsent reservations', async () => {
    const email = randomUUID();
    await context.redis.issueEmailVerificationCode(email, randomUUID(), 'hash');
    for (let i = 0; i < 4; i++)
      expect(await context.redis.consumeEmailVerificationCode(email, 'wrong')).toBe('invalid');
    expect(await context.redis.consumeEmailVerificationCode(email, 'wrong')).toBe('locked');
    expect(await context.redis.consumeEmailVerificationCode(email, 'hash')).toBe('expired');
    await context.redis.issueEmailVerificationCode(email, randomUUID(), 'hash');
    await context.redis.clearEmailVerificationCode(email);
    expect(await context.redis.consumeEmailVerificationCode(email, 'hash')).toBe('expired');
  });
  it('real Redis rejects expired codes without extending validity on mistakes', async () => {
    const email = randomUUID(),
      client = context.app.get<Redis>(REDIS_CLIENT);
    await context.redis.issueEmailVerificationCode(email, randomUUID(), 'hash');
    await client.pexpire('auth:email-verification:code:' + email, 1);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await context.redis.consumeEmailVerificationCode(email, 'hash')).toBe('expired');
  });
});
