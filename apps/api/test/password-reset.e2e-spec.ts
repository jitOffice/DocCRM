import { createHash, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { getQueueToken } from '@nestjs/bull';
import type { Queue } from 'bull';
import request from 'supertest';
import { DataSource, In } from 'typeorm';
import { AppDataSource } from '../src/database/data-source';
import { configuration } from '../src/config/configuration';
import { CommonModule } from '../src/common/common.module';
import { LoggingModule } from '../src/logging/logging.module';
import { AuthModule } from '../src/auth/auth.module';
import { AuthService } from '../src/auth/auth.service';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { ResponseInterceptor } from '../src/common/interceptors/response.interceptor';
import { configureApp } from '../src/app.setup';
import { UserEntity } from '../src/database/entities/user.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { RoleEntity } from '../src/database/entities/role.entity';
import { RolePermissionEntity } from '../src/database/entities/role-permission.entity';
import { PermissionEntity } from '../src/database/entities/permission.entity';
import { DepartmentEntity } from '../src/database/entities/department.entity';
import { DepartmentMemberEntity } from '../src/database/entities/department-member.entity';
import { RefreshTokenEntity } from '../src/database/entities/refresh-token.entity';
import { OperationLogEntity } from '../src/database/entities/operation-log.entity';
import { JitwordSessionEntity } from '../src/jitword/jitword-session.entity';
import { BusinessDocumentBindingEntity } from '../src/documents/business-document-binding.entity';
import { JitwordSessionService } from '../src/jitword/jitword-session.service';
import { JitwordClient } from '../src/jitword/jitword.client';
import { readJitwordConfiguration } from '../src/config/jitword.config';
import { RbacSeedService } from '../src/rbac/rbac-seed.service';
import { AuditService } from '../src/logging/audit.service';
import { PasswordService } from '../src/users/password.service';
import { UsersService } from '../src/users/users.service';
import { JITWORD_QUEUE, QueueService } from '../src/queue/queue.module';

// Keep real runtime methods, but do not recover other tests' sessions or reconcile
// existing roles during bootstrap. Never call resetDatabase/flushdb/migrations here.
class ScopedSessions extends JitwordSessionService {
  override async onModuleInit() {}
}
class ScopedSeeds extends RbacSeedService {
  override async onApplicationBootstrap() {}
}
describe('password reset: real HTTP, MySQL, Redis, Argon2id and JWT', () => {
  let app: INestApplication, db: DataSource, passwords: PasswordService, users: UsersService;
  let admin: UserEntity, target: UserEntity, department: DepartmentEntity, systemRole: RoleEntity;
  let adminAuth: string, oldAccess: string, cookies: string[], initialHash: string;
  const oldPassword = 'Old-Reset-Test-Password-123!';
  const newPassword = 'New-Reset-Test-Password-456!';
  const tag = 'reset_' + randomUUID().replace(/-/g, '').slice(0, 12);
  const userIds: string[] = [],
    roleIds: string[] = [],
    permissionIds: string[] = [],
    sessionIds: string[] = [];
  const code = 'system:user:reset-password';
  const bindingIds: string[] = [];
  async function createBinding(docId?: string) {
    const repo = db.getRepository(BusinessDocumentBindingEntity);
    const existing = docId ? await repo.findOneBy({ docId }) : null;
    if (existing) return existing;
    const binding = await repo.save(
      repo.create({
        businessId: randomUUID(),
        businessType: 'customer',
        docId: docId || tag + randomUUID(),
        name: tag,
        category: 'other',
        status: 'ACTIVE',
        createdBy: target.id,
      }),
    );
    bindingIds.push(binding.id);
    return binding;
  }
  async function businessSnapshot() {
    const rows = await Promise.all(
      ['customer', 'lead', 'opportunity'].map((table) =>
        db.query('SELECT * FROM `' + table + '` ORDER BY id'),
      ),
    );
    return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  }
  const endpoint = (id = target.id, auth = adminAuth) =>
    request(app.getHttpServer())
      .post(`/api/v1/admin/users/${id}/reset-password`)
      .set('Authorization', auth)
      .set('User-Agent', tag);
  async function createUser(name: string, role?: RoleEntity) {
    const user = await users.create({
      email: `${tag}_${name}_${randomUUID().slice(0, 8)}@example.com`,
      displayName: name,
      passwordHash: initialHash,
    });
    userIds.push(user.id);
    if (role) await db.getRepository(UserRoleEntity).insert({ userId: user.id, roleId: role.id });
    return user;
  }
  async function login(user: UserEntity, password = oldPassword) {
    return request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: user.email, password })
      .expect(200);
  }
  beforeAll(async () => {
    if (process.env.DB_DATABASE !== 'doccrm_test' || process.env.REDIS_DB !== '1')
      throw new Error('Isolated test resources required');
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, load: [configuration] }),
        TypeOrmModule.forRoot({
          ...AppDataSource.options,
          subscribers: [],
          migrationsRun: false,
          synchronize: false,
          logging: false,
        }),
        CommonModule,
        LoggingModule,
        AuthModule,
      ],
      providers: [
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
        { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
      ],
    })
      .overrideProvider(RbacSeedService)
      .useFactory({
        factory: (source: DataSource) => new ScopedSeeds(source),
        inject: [DataSource],
      })
      .overrideProvider(JitwordSessionService)
      .useFactory({
        factory: (source: DataSource, client: JitwordClient, queue: QueueService) =>
          new ScopedSessions(source, client, queue),
        inject: [DataSource, JitwordClient, QueueService],
      })
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
    db = app.get(DataSource);
    users = app.get(UsersService);
    passwords = app.get(PasswordService);
    initialHash = await passwords.hash(oldPassword);
    const permissions = db.getRepository(PermissionEntity);
    let permission = await permissions.findOneBy({ code });
    if (!permission) {
      permission = await permissions.save(
        permissions.create({
          code,
          name: '重置用户密码',
          module: 'system',
          action: 'reset-password',
          status: 'ACTIVE',
        }),
      );
      permissionIds.push(permission.id);
    }
    systemRole = await db.getRepository(RoleEntity).findOneByOrFail({ code: 'SYS_ADMIN' });
    // SYS_ADMIN is an existing system role; only link our new account to it.
    // Insert a missing reset grant if necessary and remove exactly that grant in cleanup.
    const grants = db.getRepository(RolePermissionEntity);
    const existing = await grants.findOneBy({ roleId: systemRole.id, permissionId: permission.id });
    if (!existing) {
      await grants.insert({ roleId: systemRole.id, permissionId: permission.id });
      grantIds.push({ roleId: systemRole.id, permissionId: permission.id });
    }
    admin = await createUser('admin', systemRole);
    target = await createUser('target');
    const departments = db.getRepository(DepartmentEntity);
    department = await departments.save(
      departments.create({ code: tag, name: tag, type: 'TEAM', status: 'ACTIVE', sortOrder: 0 }),
    );
    await db.getRepository(UserEntity).update(target.id, { primaryDepartmentId: department.id });
    await db
      .getRepository(DepartmentMemberEntity)
      .insert({ departmentId: department.id, userId: target.id, isManager: false });
    const sales = await db.getRepository(RoleEntity).findOneByOrFail({ code: 'SALES' });
    await db.getRepository(UserRoleEntity).insert({ userId: target.id, roleId: sales.id });
    adminAuth = 'Bearer ' + (await login(admin)).body.data.accessToken;
    const old = await login(target);
    oldAccess = 'Bearer ' + old.body.data.accessToken;
    cookies = (old.headers['set-cookie'] as unknown as string[]).map(
      (cookie) => cookie.split(';')[0],
    );
  });
  const grantIds: Array<{ roleId: string; permissionId: string }> = [];
  afterAll(async () => {
    try {
      if (db?.isInitialized) {
        // Delete only rows owned by UUIDs created by this suite. No table-wide deletes.
        for (const userId of userIds) {
          await db.getRepository(RefreshTokenEntity).delete({ userId });
          await db.query('DELETE FROM sys_notification WHERE recipient_id = ?', [userId]);
          await db.getRepository(UserRoleEntity).delete({ userId });
          await db.getRepository(DepartmentMemberEntity).delete({ userId });
          await db.getRepository(JitwordSessionEntity).delete({ actorId: userId });
          await db.getRepository(OperationLogEntity).delete({ userId });
          await db.getRepository(OperationLogEntity).delete({ resourceId: userId });
        }
        for (const grant of grantIds) await db.getRepository(RolePermissionEntity).delete(grant);
        if (bindingIds.length)
          await db.getRepository(BusinessDocumentBindingEntity).delete({ id: In(bindingIds) });
        if (roleIds.length) {
          await db.getRepository(RolePermissionEntity).delete({ roleId: In(roleIds) });
          await db.getRepository(RoleEntity).delete({ id: In(roleIds) });
        }
        if (permissionIds.length)
          await db.getRepository(PermissionEntity).delete({ id: In(permissionIds) });
        if (userIds.length) await db.getRepository(UserEntity).delete({ id: In(userIds) });
        if (department) await db.getRepository(DepartmentEntity).delete(department.id);
        const queue = app.get<Queue>(getQueueToken(JITWORD_QUEUE));
        const jobs = await queue.getJobs(['completed', 'failed', 'delayed', 'waiting']);
        for (const job of jobs) if (sessionIds.includes(job.data.sessionId)) await job.remove();
      }
    } finally {
      if (app) await app.close();
    }
  });
  it('loads the reset permission into the current user profile', async () => {
    const r = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', adminAuth)
      .expect(200);
    expect(r.body.data.permissions).toContain(code);
  });
  it('returns 401 without authentication', async () => {
    await endpoint(target.id, '').send({ newPassword }).expect(401);
  });
  it.each(['ADMIN', 'DEPARTMENT_MANAGER', 'SALES'])(
    'blocks real %s calls even with a deliberately misassigned reset grant',
    async (roleCode) => {
      const roles = db.getRepository(RoleEntity);
      const role = await roles.save(
        roles.create({ code: tag + roleCode, name: roleCode, status: 'ACTIVE', isSystem: false }),
      );
      roleIds.push(role.id);
      const p = await db.getRepository(PermissionEntity).findOneByOrFail({ code });
      await db.getRepository(RolePermissionEntity).insert({ roleId: role.id, permissionId: p.id });
      const ordinary = await createUser(roleCode, role);
      const auth = 'Bearer ' + (await login(ordinary)).body.data.accessToken;
      await endpoint(target.id, auth).send({ newPassword }).expect(403);
      expect((await users.findById(target.id))?.passwordHash).toBe(initialHash);
      const assignPermission = await db
        .getRepository(PermissionEntity)
        .findOneByOrFail({ code: 'system:role:assign' });
      await db
        .getRepository(RolePermissionEntity)
        .insert({ roleId: role.id, permissionId: assignPermission.id });
      await request(app.getHttpServer())
        .post(`/api/v1/admin/users/${ordinary.id}/roles`)
        .set('Authorization', auth)
        .send({ roleIds: [systemRole.id] })
        .expect(403);
    },
  );
  it('returns 404 for unknown and soft-deleted users; validates UUID', async () => {
    await endpoint(randomUUID()).send({ newPassword }).expect(404);
    const deleted = await createUser('deleted');
    await db.getRepository(UserEntity).softDelete(deleted.id);
    await endpoint(deleted.id).send({ newPassword }).expect(404);
    await endpoint('invalid-id').send({ newPassword }).expect(400);
  });
  it.each([
    {},
    { newPassword: null },
    { newPassword: 123 },
    { newPassword: 'short' },
    { newPassword: 'x'.repeat(129) },
    { newPassword, status: 'ACTIVE' },
  ])('rejects invalid HTTP payload without changing credentials', async (body) => {
    const r = await endpoint().send(body).expect(400);
    expect(r.body.data).toBeNull();
    expect(JSON.stringify(r.body)).not.toContain(newPassword);
    expect((await users.findById(target.id))?.passwordHash).toBe(initialHash);
  });
  it('rolls back credentials, version, refresh and JitWord markers on audit failure', async () => {
    const before = (await users.findById(target.id))!;
    const sessions = db.getRepository(JitwordSessionEntity);
    const binding = await createBinding();
    const session = await sessions.save(
      sessions.create({
        actorId: target.id,
        bindingId: binding.id,
        businessId: randomUUID(),
        businessType: 'customer',
        docId: tag,
        origin: 'http://127.0.0.1:5173',
        permission: 'EDIT',
        status: 'ISSUING',
        expiresAt: new Date(Date.now() + 600000),
        jti: null,
      }),
    );
    sessionIds.push(session.id);
    // Failure injection tests rollback only; successful API results use real dependencies.
    const audit = jest
      .spyOn(app.get(AuditService), 'record')
      .mockRejectedValueOnce(new Error('injected audit failure'));
    try {
      await endpoint().send({ newPassword }).expect(500);
    } finally {
      audit.mockRestore();
    }
    expect(await users.findById(target.id)).toMatchObject({
      passwordHash: before.passwordHash,
      authVersion: before.authVersion,
    });
    expect(await sessions.findOneByOrFail({ id: session.id })).toMatchObject({ status: 'ISSUING' });
    expect(
      await db
        .getRepository(RefreshTokenEntity)
        .countBy({ userId: target.id, revokedAt: (await import('typeorm')).IsNull() }),
    ).toBeGreaterThan(0);
  });
  it('resets with Argon2id, increments authVersion and preserves roles/departments/team/business rows', async () => {
    const before = (await users.findById(target.id))!;
    const roles = await db.getRepository(UserRoleEntity).findBy({ userId: target.id });
    const teams = await db.getRepository(DepartmentMemberEntity).findBy({ userId: target.id });
    const businessBefore = await businessSnapshot();
    const response = await endpoint().send({ newPassword }).expect(200);
    expect(response.body.data).toEqual({ success: true });
    const after = (await users.findById(target.id))!;
    expect(after.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await passwords.verify(after.passwordHash, newPassword)).toBe(true);
    expect(after.authVersion).toBe(before.authVersion + 1);
    for (const key of [
      'username',
      'email',
      'displayName',
      'phone',
      'status',
      'primaryDepartmentId',
    ] as const)
      expect(after[key]).toEqual(before[key]);
    expect(await db.getRepository(UserRoleEntity).findBy({ userId: target.id })).toEqual(roles);
    expect(await db.getRepository(DepartmentMemberEntity).findBy({ userId: target.id })).toEqual(
      teams,
    );
    expect(await businessSnapshot()).toEqual(businessBefore);
  });
  it('invalidates the old password, every old access token and refresh token', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: target.email, password: oldPassword })
      .expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', oldAccess)
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookies)
      .expect(401);
    const loggedIn = await login(target, newPassword);
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer ' + loggedIn.body.data.accessToken)
      .expect(200);
  });
  it('revokes previously issuing document sessions in the real session store', async () => {
    const rows = await db.getRepository(JitwordSessionEntity).findBy({ actorId: target.id });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.status === 'REVOKED')).toBe(true);
  });
  it('records actor, target, email, time, IP and user agent without passwords or hashes', async () => {
    const audit = await db
      .getRepository(OperationLogEntity)
      .findOneByOrFail({ resourceId: target.id, action: 'system.user.password.reset' });
    expect(audit).toMatchObject({
      userId: admin.id,
      result: 'SUCCESS',
      userAgent: tag,
      summary: '管理员重置了用户密码。',
    });
    expect(audit.metadata).toMatchObject({ email: target.email });
    expect(audit.createdAt).toBeInstanceOf(Date);
    expect(audit.ip).toBeTruthy();
    const text = JSON.stringify(audit);
    for (const secret of [
      oldPassword,
      newPassword,
      initialHash,
      (await users.findById(target.id))!.passwordHash,
    ])
      expect(text).not.toContain(secret);
  });
  it.each(['DISABLED', 'LOCKED', 'PENDING', 'REJECTED'] as const)(
    'preserves %s status',
    async (status) => {
      const user = await createUser(status);
      await db.getRepository(UserEntity).update(user.id, { status });
      await endpoint(user.id).send({ newPassword }).expect(200);
      expect((await users.findById(user.id))?.status).toBe(status);
    },
  );
  it('rejects delayed login session issuance after reset instead of creating an escaped refresh token', async () => {
    const stale = (await users.findById(target.id))!;
    await endpoint().send({ newPassword }).expect(200);
    await expect(
      (app.get(AuthService) as any).createSession(stale, { ip: '127.0.0.1', userAgent: tag }),
    ).rejects.toMatchObject({ status: 401 });
  });
  it('preserves existing user create/edit/role assignment/disable/enable routes', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/admin/users')
      .set('Authorization', adminAuth)
      .send({
        username: tag + '_created',
        email: tag + '_created@example.com',
        displayName: '回归测试',
        password: oldPassword,
      })
      .expect(201);
    const id = created.body.data.id;
    userIds.push(id);
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${id}`)
      .set('Authorization', adminAuth)
      .send({ displayName: '已编辑' })
      .expect(200);
    const sales = await db.getRepository(RoleEntity).findOneByOrFail({ code: 'SALES' });
    await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${id}/roles`)
      .set('Authorization', adminAuth)
      .send({ roleIds: [sales.id] })
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${id}/disable`)
      .set('Authorization', adminAuth)
      .expect(200);
    const enabled = await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${id}/enable`)
      .set('Authorization', adminAuth)
      .expect(200);
    expect(enabled.body.data).toMatchObject({
      displayName: '已编辑',
      status: 'ACTIVE',
      roles: [expect.objectContaining({ id: sales.id })],
    });
  });
  const live =
    process.env.DOCCRM_PASSWORD_RESET_LIVE === '1' && !!process.env.DOCCRM_RESET_LIVE_DOC_ID;
  (live ? it : it.skip)(
    'revokes an actual remote JitWord session before reporting success',
    async () => {
      const binding = await createBinding(process.env.DOCCRM_RESET_LIVE_DOC_ID!);
      const session = await app.get(JitwordSessionService).issueForBinding({
        actorId: target.id,
        displayName: target.displayName,
        docId: process.env.DOCCRM_RESET_LIVE_DOC_ID!,
        bindingId: binding.id,
        businessId: binding.businessId,
        businessType: 'customer',
        origin: 'http://127.0.0.1:5173',
        authorize: async () => 'EDIT',
      });
      sessionIds.push(session.sessionId);
      const config = readJitwordConfiguration(process.env);
      const exchange = await fetch(config.apiBaseUrl + '/embed/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticket: session.ticket, origin: 'http://127.0.0.1:5173' }),
        signal: AbortSignal.timeout(config.timeoutMs),
      });
      expect(exchange.ok).toBe(true);
      const remoteSession = (await exchange.json()) as { code: number; data: { token: string } };
      expect(remoteSession.code).toBe(200);
      const probe = () =>
        fetch(
          config.apiBaseUrl +
            '/export/docx/' +
            encodeURIComponent(process.env.DOCCRM_RESET_LIVE_DOC_ID!),
          {
            headers: { Authorization: 'Bearer ' + remoteSession.data.token },
            signal: AbortSignal.timeout(config.timeoutMs),
          },
        );
      const before = await probe();
      expect(before.ok).toBe(true);
      await before.body?.cancel();
      await endpoint().send({ newPassword }).expect(200);
      expect(
        await db.getRepository(JitwordSessionEntity).findOneByOrFail({ id: session.sessionId }),
      ).toMatchObject({ status: 'REVOKED', revokeReason: 'USER_PASSWORD_RESET' });
      const after = await probe();
      expect([401, 403]).toContain(after.status);
      await after.body?.cancel();
    },
  );
});
