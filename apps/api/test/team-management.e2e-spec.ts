import { randomBytes, randomUUID, createHash } from 'node:crypto';
import fs from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import request from 'supertest';
import { DataSource, In } from 'typeorm';
import { AppDataSource } from '../src/database/data-source';
import { configuration } from '../src/config/configuration';
import { CommonModule } from '../src/common/common.module';
import { LoggingModule } from '../src/logging/logging.module';
import { AuthModule } from '../src/auth/auth.module';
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
import { RegistrationInvitationEntity } from '../src/database/entities/registration-invitation.entity';
import { RegistrationDeviceUseEntity } from '../src/database/entities/registration-device-use.entity';
import { JitwordSessionService } from '../src/jitword/jitword-session.service';
import { JitwordClient } from '../src/jitword/jitword.client';
import { RbacSeedService } from '../src/rbac/rbac-seed.service';
import { PasswordService } from '../src/users/password.service';
import { QueueService } from '../src/queue/queue.module';
import { SMTP_TRANSPORT } from '../src/auth/email-verification.service';
import { PermissionService } from '../src/rbac/permission.service';
import { TokenService } from '../src/auth/token.service';

class ScopedSessions extends JitwordSessionService {
  override async onModuleInit() {}
}
class ScopedSeeds extends RbacSeedService {
  override async onApplicationBootstrap() {}
}
describe('team management: real MySQL, HTTP, JWT and email verification; no database reset', () => {
  let app: INestApplication,
    db: DataSource,
    admin: UserEntity,
    localAdmin: UserEntity,
    leader: UserEntity,
    member: UserEntity,
    outsider: UserEntity;
  let company: DepartmentEntity,
    department: DepartmentEntity,
    team: DepartmentEntity,
    other: DepartmentEntity;
  let role: RoleEntity,
    sales: RoleEntity,
    adminToken: string,
    localToken: string,
    leaderToken: string,
    memberToken: string;
  let initialBusinessHash: string;
  const tag = 'team_' + randomUUID().replace(/-/g, '').slice(0, 12),
    password = 'Team-Acceptance-Strong-123!';
  const userIds: string[] = [],
    roleIds: string[] = [],
    departmentIds: string[] = [],
    invitationIds: string[] = [];
  const mailbox = new Map<string, string>();
  const api = (method: 'get' | 'post' | 'patch' | 'delete', url: string, token = adminToken) =>
    request(app.getHttpServer())
      [method]('/api/v1/' + url)
      .set('Authorization', token)
      .set('User-Agent', tag);
  async function token(user: UserEntity) {
    const auth = app.get(PermissionService).toAuthUser(user);
    return 'Bearer ' + (await app.get(TokenService).issueAccessToken(auth, user.authVersion)).token;
  }
  async function createUser(name: string, departmentId: string | null, roleId?: string) {
    const repo = db.getRepository(UserEntity);
    const saved = await repo.save(
      repo.create({
        username: tag + '_' + randomBytes(4).toString('hex'),
        email: tag + '_' + name + '@example.com',
        displayName: name,
        passwordHash: await app.get(PasswordService).hash(password),
        primaryDepartmentId: departmentId,
        status: 'ACTIVE',
        authVersion: 0,
      }),
    );
    userIds.push(saved.id);
    if (roleId) await db.getRepository(UserRoleEntity).insert({ userId: saved.id, roleId });
    return saved;
  }
  async function invite() {
    const response = await api('post', 'admin/registration-invitations')
      .send({ departmentId: department.id, roleIds: [sales.id], expiresInHours: 72 })
      .expect(201);
    invitationIds.push(response.body.data.id);
    return response.body.data;
  }
  async function register(invitationCode: string) {
    const email = tag + '_' + randomUUID().slice(0, 8) + '@example.com';
    await api('post', 'auth/email-verification/send', '').send({ email }).expect(200);
    const result = await api('post', 'auth/register', '').send({
      email,
      password,
      fingerprint: randomBytes(16).toString('hex'),
      invitationCode,
      verificationCode: mailbox.get(email),
    });
    const user = await db.getRepository(UserEntity).findOneBy({ email });
    if (user) userIds.push(user.id);
    return { result, user };
  }
  async function businessHash() {
    const rows = await Promise.all(
      ['customer', 'lead', 'opportunity'].map((t) =>
        db.query('SELECT * FROM `' + t + '` ORDER BY id'),
      ),
    );
    return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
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
      .overrideProvider(SMTP_TRANSPORT)
      .useValue({
        sendMail: async (mail: { to: string; text: string }) => {
          const code = mail.text.match(/\b\d{6}\b/)?.[0];
          if (!code) throw new Error('Missing verification code');
          mailbox.set(mail.to, code);
          return { messageId: tag };
        },
      })
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    db = app.get(DataSource);
    await db.runMigrations();
    await app.init();
    initialBusinessHash = await businessHash();
    const departments = db.getRepository(DepartmentEntity);
    const addDepartment = async (
      name: string,
      type: DepartmentEntity['type'],
      parentId: string | null,
    ) => {
      const d = await departments.save(
        departments.create({
          code: tag + '_' + name,
          name,
          type,
          parentId,
          status: 'ACTIVE',
          sortOrder: 0,
        }),
      );
      departmentIds.push(d.id);
      return d;
    };
    company = await addDepartment('验收企业', 'COMPANY', null);
    department = await addDepartment('研发部', 'DEPARTMENT', company.id);
    team = await addDepartment('前端组', 'TEAM', department.id);
    other = await addDepartment('独立企业', 'COMPANY', null);
    const roles = db.getRepository(RoleEntity);
    const systemRole = await roles.findOneByOrFail({ code: 'SYS_ADMIN' });
    sales = await roles.findOneByOrFail({ code: 'SALES' });
    role = await roles.save(
      roles.create({ code: tag, name: '部门管理员验收', isSystem: false, status: 'ACTIVE' }),
    );
    roleIds.push(role.id);
    const permissions = await db.getRepository(PermissionEntity).findBy({
      code: In([
        'system:user:read',
        'system:user:create',
        'system:user:update',
        'system:user:disable',
        'system:role:assign',
        'system:role:read',
        'system:department:read',
        'system:department:create',
        'system:department:update',
        'system:department:disable',
      ]),
    });
    await db
      .getRepository(RolePermissionEntity)
      .insert(permissions.map((p) => ({ roleId: role.id, permissionId: p.id })));
    admin = await createUser('系统管理员', null, systemRole.id);
    localAdmin = await createUser('部门管理员', department.id, role.id);
    leader = await createUser('部门负责人', department.id, role.id);
    await departments.update(department.id, { leaderId: leader.id });
    member = await createUser('测试成员', department.id, sales.id);
    outsider = await createUser('外部成员', other.id);
    await db
      .getRepository(DepartmentMemberEntity)
      .insert({ userId: member.id, departmentId: team.id, isManager: false });
    adminToken = await token(admin);
    localToken = await token(localAdmin);
    leaderToken = await token(leader);
    memberToken = await token(outsider);
    if (process.env.TEAM_BROWSER_STATE) {
      await app.listen(3106, '127.0.0.1');
      fs.writeFileSync(
        process.env.TEAM_BROWSER_STATE,
        JSON.stringify({
          email: admin.email,
          password,
          companyId: company.id,
          departmentId: department.id,
          teamId: team.id,
          memberEmail: member.email,
          tag,
        }),
      );
    }
  });
  afterAll(async () => {
    try {
      if (db?.isInitialized) {
        if (initialBusinessHash) expect(await businessHash()).toBe(initialBusinessHash);
        if (invitationIds.length)
          await db.getRepository(RegistrationInvitationEntity).delete({ id: In(invitationIds) });
        if (departmentIds.length) {
          await db
            .getRepository(RegistrationInvitationEntity)
            .delete({ departmentId: In(departmentIds) });
          await db
            .getRepository(DepartmentEntity)
            .update({ id: In(departmentIds) }, { leaderId: null });
        }
        for (const userId of userIds) {
          await db.getRepository(RegistrationDeviceUseEntity).delete({ userId });
          await db.getRepository(RefreshTokenEntity).delete({ userId });
          await db.query('DELETE FROM sys_notification WHERE recipient_id = ?', [userId]);
          await db.getRepository(UserRoleEntity).delete({ userId });
          await db.getRepository(DepartmentMemberEntity).delete({ userId });
          await db.getRepository(OperationLogEntity).delete({ userId });
          await db.getRepository(OperationLogEntity).delete({ resourceId: userId });
        }
        if (userIds.length) await db.getRepository(UserEntity).delete({ id: In(userIds) });
        if (roleIds.length) {
          await db.getRepository(RolePermissionEntity).delete({ roleId: In(roleIds) });
          await db.getRepository(RoleEntity).delete({ id: In(roleIds) });
        }
        for (const id of departmentIds.reverse()) {
          await db.getRepository(OperationLogEntity).delete({ resourceId: id });
          await db.getRepository(DepartmentEntity).delete(id);
        }
        for (const id of invitationIds)
          await db.getRepository(OperationLogEntity).delete({ resourceId: id });
      }
    } finally {
      if (app) await app.close();
    }
  });
  it('counts primary department plus team once at every ancestor', async () => {
    const result = await api('get', 'admin/departments').expect(200);
    const root = result.body.data.find((n: DepartmentEntity) => n.id === company.id);
    expect(root.memberCount).toBe(3);
    expect(root.children[0].memberCount).toBe(3);
    expect(root.children[0].children[0].memberCount).toBe(1);
  });
  it('combines descendant organization, name and role without duplicates', async () => {
    const r = await api('get', 'admin/users')
      .query({
        departmentId: company.id,
        includeDescendants: true,
        q: member.displayName,
        roleId: sales.id,
      })
      .expect(200);
    expect(r.body.data.total).toBe(1);
    expect(r.body.data.items[0].primaryDepartment.name).toBe(department.name);
    expect(r.body.data.items[0].teams[0].name).toBe(team.name);
  });
  it('searches by the real member email', async () => {
    const r = await api('get', 'admin/users')
      .query({ q: member.email, departmentId: team.id, includeDescendants: true })
      .expect(200);
    expect(r.body.data.items.map((u: UserEntity) => u.id)).toEqual([member.id]);
  });
  it('rejects unauthenticated member list access', async () => {
    await api('get', 'admin/users', '').expect(401);
  });
  it('ordinary members cannot use management APIs', async () => {
    await api('get', 'admin/users', memberToken).expect(403);
  });
  it.each(['ordinary administrator', 'department leader'])(
    'restricts %s trees and unfiltered lists',
    async (kind) => {
      const auth = kind === 'department leader' ? leaderToken : localToken;
      const r = await api('get', 'admin/departments', auth).expect(200);
      expect(r.body.data.map((d: DepartmentEntity) => d.id)).toEqual([department.id]);
      const users = await api('get', 'admin/users', auth).expect(200);
      expect(users.body.data.items.some((u: UserEntity) => u.id === outsider.id)).toBe(false);
    },
  );
  it.each(['get', 'patch', 'delete'] as const)(
    'rejects forged %s requests targeting another organization member',
    async (method) => {
      await api(method, 'admin/users/' + outsider.id, localToken)
        .send(method === 'patch' ? { displayName: 'tampered' } : {})
        .expect(403);
    },
  );
  it('blocks assigning a member to an unauthorized organization', async () => {
    await api('patch', 'admin/users/' + member.id, localToken)
      .send({ primaryDepartmentId: other.id })
      .expect(403);
  });
  it('blocks cross-company member filtering and organization edits', async () => {
    await api('get', 'admin/users', localToken).query({ departmentId: other.id }).expect(403);
    await api('patch', 'admin/departments/' + other.id, localToken)
      .send({ name: 'tampered' })
      .expect(403);
  });
  it('blocks role escalation and cross-organization team membership', async () => {
    await api('post', 'admin/users/' + member.id + '/roles', localToken)
      .send({ roleIds: [sales.id] })
      .expect(403);
    await api('post', 'admin/departments/' + team.id + '/members', localToken)
      .send({ userIds: [outsider.id] })
      .expect(403);
  });
  it('preserves circular hierarchy and nonempty organization deletion protections', async () => {
    await api('patch', 'admin/departments/' + department.id)
      .send({ parentId: department.id })
      .expect(400);
    await api('delete', 'admin/departments/' + company.id).expect(409);
  });
  it('creates a member with real department, status and roles in one request', async () => {
    const r = await api('post', 'admin/users')
      .send({
        username: tag + '_created',
        displayName: '新增成员',
        email: tag + '_created@example.com',
        password,
        primaryDepartmentId: department.id,
        roleIds: [sales.id],
        status: 'DISABLED',
      })
      .expect(201);
    userIds.push(r.body.data.id);
    expect(r.body.data.status).toBe('DISABLED');
    expect(r.body.data.roles[0].id).toBe(sales.id);
    expect(r.body.data.primaryDepartment.id).toBe(department.id);
    await api('patch', 'admin/users/' + r.body.data.id)
      .send({ displayName: '已编辑成员' })
      .expect(200);
    await api('delete', 'admin/users/' + r.body.data.id).expect(200);
    expect(
      (
        await db
          .getRepository(UserEntity)
          .findOne({ where: { id: r.body.data.id }, withDeleted: true })
      )?.deletedAt,
    ).not.toBeNull();
  });
  it('protects the current account and organization leaders from deletion', async () => {
    await api('delete', 'admin/users/' + admin.id).expect(400);
    await api('delete', 'admin/users/' + leader.id).expect(409);
  });
  it('rejects invalid invitation expiry and unauthorized roles', async () => {
    await api('post', 'admin/registration-invitations')
      .send({ departmentId: department.id, roleIds: [sales.id], expiresInHours: 0 })
      .expect(400);
    const r = await db.getRepository(RoleEntity).findOneByOrFail({ code: 'SYS_ADMIN' });
    await api('post', 'admin/registration-invitations')
      .send({ departmentId: department.id, roleIds: [r.id], expiresInHours: 24 })
      .expect(400);
  });
  it('validates and revokes a persisted invitation', async () => {
    const invitation = await invite();
    await api('post', 'auth/invitations/validate', '')
      .send({ invitationCode: invitation.token })
      .expect(200);
    await api('delete', 'admin/registration-invitations/' + invitation.id).expect(200);
    await api('post', 'auth/invitations/validate', '')
      .send({ invitationCode: invitation.token })
      .expect(400);
  });
  it('rejects an expired invitation', async () => {
    const invitation = await invite();
    await db
      .getRepository(RegistrationInvitationEntity)
      .update(invitation.id, { expiresAt: new Date(Date.now() - 1000) });
    await api('post', 'auth/invitations/validate', '')
      .send({ invitationCode: invitation.token })
      .expect(400);
  });
  it('keeps email verification mandatory even with a valid invitation', async () => {
    const invitation = await invite();
    await api('post', 'auth/register', '')
      .send({
        email: tag + '_invalid@example.com',
        password,
        fingerprint: randomBytes(16).toString('hex'),
        invitationCode: invitation.token,
        verificationCode: '000000',
      })
      .expect(400);
    expect(
      (await db.getRepository(RegistrationInvitationEntity).findOneByOrFail({ id: invitation.id }))
        .usedAt,
    ).toBeNull();
  });
  it('consumes invitation once, stays pending and constrains review', async () => {
    const invitation = await invite();
    const { result, user } = await register(invitation.token);
    expect(result.status).toBe(200);
    expect(user?.status).toBe('PENDING');
    expect(user?.primaryDepartmentId).toBe(department.id);
    expect(await db.getRepository(UserRoleEntity).countBy({ userId: user!.id })).toBe(0);
    await api('post', 'auth/invitations/validate', '')
      .send({ invitationCode: invitation.token })
      .expect(400);
    await api('post', 'admin/users/' + user!.id + '/approve-registration')
      .send({ primaryDepartmentId: other.id, roleIds: [sales.id] })
      .expect(403);
    await api('post', 'admin/users/' + user!.id + '/approve-registration')
      .send({ primaryDepartmentId: department.id, roleIds: [sales.id] })
      .expect(200);
    const logs = await db.getRepository(OperationLogEntity).findBy({ resourceId: invitation.id });
    expect(logs.map((l) => l.action)).toContain('auth.invitation.used');
    expect(JSON.stringify(logs)).not.toContain(invitation.token);
  });
  it('allows only one concurrent registration to consume an invitation', async () => {
    const invitation = await invite();
    const results = await Promise.all([register(invitation.token), register(invitation.token)]);
    expect(results.map((r) => r.result.status).sort()).toEqual([200, 400]);
  });
  it('preserves existing business records', async () => {
    expect(await businessHash()).toBe(initialBusinessHash);
  });
  it('supports optional browser acceptance on a separate API port', async () => {
    if (!process.env.TEAM_BROWSER_STATE) return;
    const deadline = Date.now() + 300000;
    while (!fs.existsSync(process.env.TEAM_BROWSER_STATE + '.done') && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 500));
    expect(fs.existsSync(process.env.TEAM_BROWSER_STATE + '.done')).toBe(true);
    // The browser creates genuine records with this suite's prefix; clean only those records.
    const created = await db
      .getRepository(UserEntity)
      .createQueryBuilder('u')
      .withDeleted()
      .where('u.username LIKE :prefix', { prefix: tag + '%' })
      .getMany();
    for (const user of created) if (!userIds.includes(user.id)) userIds.push(user.id);
    expect(
      JSON.parse(fs.readFileSync(process.env.TEAM_BROWSER_STATE + '.done', 'utf8')).passed.length,
    ).toBeGreaterThanOrEqual(12);
  }, 360000);
});
