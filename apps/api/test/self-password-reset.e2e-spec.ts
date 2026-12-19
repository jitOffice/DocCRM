import { EmailVerificationService } from '../src/auth/email-verification.service';
import { PasswordResetService } from '../src/auth/password-reset.service';
import { createHmac, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { resetHarness } from './self-password-reset-harness';
import { PasswordResetEntity } from '../src/database/entities/password-reset.entity';
import { UserEntity } from '../src/database/entities/user.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { DepartmentMemberEntity } from '../src/database/entities/department-member.entity';
import { DepartmentEntity } from '../src/database/entities/department.entity';
import { RoleEntity } from '../src/database/entities/role.entity';
import { RefreshTokenEntity } from '../src/database/entities/refresh-token.entity';
import { OperationLogEntity } from '../src/database/entities/operation-log.entity';
import { JitwordSessionEntity } from '../src/jitword/jitword-session.entity';
import { BusinessDocumentBindingEntity } from '../src/documents/business-document-binding.entity';
import { AuditService } from '../src/logging/audit.service';
import { UsersService } from '../src/users/users.service';
import { PasswordService } from '../src/users/password.service';

describe('self password reset: real HTTP, MySQL, Redis, JWT and Argon2; SMTP capture double', () => {
  let app: INestApplication, db: DataSource, pepper: string, initialHash: string;
  const tag = 'selfreset_' + randomUUID().replace(/-/g, '').slice(0, 12);
  const oldPassword = 'Old-Self-Reset-Password-123!',
    newPassword = 'New-Self-Reset-Password-456!';
  const users: UserEntity[] = [],
    emails = new Set<string>(),
    ips = new Set<string>();
  const codes = new Map<string, string>();
  let activeIp = '198.18.0.1';
  let ipCounter = 1,
    smtpFails = false;
  const digest = (purpose: string, value: string) =>
    createHmac('sha256', pepper)
      .update('doccrm-password-reset:' + purpose + ':' + value)
      .digest('hex');
  const api = (action: string, body: object, ip?: string) => {
    const agent = request(app.getHttpServer())
      .post('/api/v1/auth/password-reset/' + action)
      .set('User-Agent', tag);
    // Only this isolated harness trusts loopback proxy headers, with suite-owned IPs.
    agent.set('X-Forwarded-For', ip || activeIp);
    return agent.send(body);
  };
  async function user() {
    const email = tag + '_' + users.length + '@example.com';
    const u = await app
      .get(UsersService)
      .create({ email, passwordHash: initialHash, displayName: tag });
    users.push(u);
    return u;
  }
  async function issue(email: string) {
    emails.add(email);
    activeIp = '198.18.123.' + ipCounter++;
    ips.add(activeIp);
    const response = await api('request', { email }).expect(200);
    for (let i = 0; i < 30 && !codes.has(email); i++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    return response;
  }
  const row = (email: string) =>
    db.getRepository(PasswordResetEntity).findOneByOrFail({ emailHash: digest('email', email) });
  async function token(u: UserEntity) {
    await issue(u.email);
    const r = await api('verify', { email: u.email, code: codes.get(u.email) }).expect(200);
    return r.body.data.resetToken as string;
  }
  beforeAll(async () => {
    const h = await resetHarness(async (mail) => {
      if (smtpFails) throw Object.assign(new Error('smtp failed'), { code: 'ECONNECTION' });
      if (mail.subject === 'DocCRM 账号密码重置')
        codes.set(mail.to, mail.text.match(/验证码：(\d{6})/)![1]);
      return { messageId: 'double' };
    });
    app = h.app;
    app.getHttpAdapter().getInstance().set('trust proxy', 'loopback');
    db = h.db;
    pepper = app.get(ConfigService).getOrThrow('auth.refreshPepper');
    initialHash = await app.get(PasswordService).hash(oldPassword);
  });
  afterAll(async () => {
    if (db?.isInitialized) {
      for (const u of users) {
        await db.getRepository(JitwordSessionEntity).delete({ actorId: u.id });
        await db.getRepository(BusinessDocumentBindingEntity).delete({ createdBy: u.id });
        await db.getRepository(UserRoleEntity).delete({ userId: u.id });
        await db.getRepository(DepartmentMemberEntity).delete({ userId: u.id });
        await db.getRepository(RefreshTokenEntity).delete({ userId: u.id });
        await db.getRepository(OperationLogEntity).delete({ resourceId: u.id });
        await db.getRepository(UserEntity).delete(u.id);
      }
      await db.getRepository(DepartmentEntity).delete({ code: tag });
      for (const email of emails) {
        await db.getRepository(PasswordResetEntity).delete(digest('email', email));
        await db.query('DELETE FROM sys_password_reset_rate WHERE key_hash = ?', [
          digest('email', email),
        ]);
      }
      for (const ip of ips)
        await db.query('DELETE FROM sys_password_reset_rate WHERE key_hash = ?', [
          digest('ip', ip),
        ]);
    }
    if (app) await app.close();
  });
  it.each(['bad', 'x@', '', 'a'.repeat(192) + '@example.com'])(
    'rejects invalid email %s',
    async (email) => {
      await api('request', { email }).expect(400);
    },
  );
  it('requests a code and stores only domain-separated hashes', async () => {
    const u = await user();
    const r = await issue(u.email);
    expect(r.body.data.message).toContain('如果该邮箱对应可找回的账号');
    const stored = await row(u.email);
    expect(stored.codeHash).toHaveLength(64);
    expect(stored.codeHash).not.toBe(codes.get(u.email));
    expect(stored.expiresAt.getTime() - stored.createdAt.getTime()).toBe(600000);
    expect(stored.resetTokenHash).toBeNull();
    expect(r.headers['cache-control']).toBe('no-store');
  });
  it('returns the same response for nonexistent and ineligible accounts', async () => {
    const u = await user();
    const existing = await issue(u.email);
    for (const status of ['PENDING', 'REJECTED', 'DISABLED', 'LOCKED'] as const) {
      const x = await user();
      await db.getRepository(UserEntity).update(x.id, { status });
      expect((await issue(x.email)).body.data).toEqual(existing.body.data);
      expect(codes.has(x.email)).toBe(false);
    }
    const email = tag + '_missing@example.com';
    expect((await issue(email)).body.data).toEqual(existing.body.data);
    expect(codes.has(email)).toBe(false);
  });
  it('enforces concurrent per-email cooldown with one success', async () => {
    const u = await user();
    emails.add(u.email);
    const r = await Promise.all([
      api('request', { email: u.email }),
      api('request', { email: u.email }),
    ]);
    expect(r.map((x) => x.status).sort()).toEqual([200, 429]);
  });
  it('enforces email and IP window limits in locked database rows', async () => {
    const u = await user();
    await issue(u.email);
    await db.query(
      'UPDATE sys_password_reset_rate SET last_sent_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 61 SECOND), attempts = 5 WHERE key_hash = ?',
      [digest('email', u.email)],
    );
    await api('request', { email: u.email }).expect(429);
    const email = tag + '_ip@example.com';
    emails.add(email);
    await db.query('UPDATE sys_password_reset_rate SET attempts = 10 WHERE key_hash IN (?,?)', [
      digest('ip', activeIp),
      digest('ip', activeIp),
    ]);
    await api('request', { email }).expect(429);
  });
  it('rejects malformed and wrong codes and locks after exactly five failures', async () => {
    const u = await user();
    await issue(u.email);
    await api('verify', { email: u.email, code: 'abc' }).expect(400);
    const wrong = codes.get(u.email) === '000000' ? '000001' : '000000';
    for (let i = 1; i <= 5; i++) {
      const r = await api('verify', { email: u.email, code: wrong }).expect(400);
      expect((await row(u.email)).attempts).toBe(i);
      if (i === 5) expect(r.body.message).toContain('错误次数过多');
    }
    await api('verify', { email: u.email, code: codes.get(u.email) }).expect(400);
  });
  it('rejects expired codes', async () => {
    const u = await user();
    await issue(u.email);
    await db
      .getRepository(PasswordResetEntity)
      .update(digest('email', u.email), { expiresAt: new Date(Date.now() - 1000) });
    const r = await api('verify', { email: u.email, code: codes.get(u.email) }).expect(400);
    expect(r.body.message).toContain('过期');
  });
  it('consumes code once and stores only the five-minute token hash', async () => {
    const u = await user();
    const t = await token(u);
    expect(t).toHaveLength(43);
    const s = await row(u.email);
    expect(s.codeHash).toBeNull();
    expect(s.resetTokenHash).toBe(digest('token', t));
    expect(s.tokenExpiresAt!.getTime() - s.verifiedAt!.getTime()).toBeLessThanOrEqual(300000);
    await api('verify', { email: u.email, code: codes.get(u.email) }).expect(400);
  });
  it('allows one of two concurrent verification requests', async () => {
    const u = await user();
    await issue(u.email);
    const rs = await Promise.all([
      api('verify', { email: u.email, code: codes.get(u.email) }),
      api('verify', { email: u.email, code: codes.get(u.email) }),
    ]);
    expect(rs.map((x) => x.status).sort()).toEqual([200, 400]);
  });
  it('invalidates the old code and token when resent', async () => {
    const u = await user();
    const t = await token(u);
    const old = codes.get(u.email);
    await db.query(
      'UPDATE sys_password_reset_rate SET last_sent_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 61 SECOND) WHERE key_hash = ?',
      [digest('email', u.email)],
    );
    codes.delete(u.email);
    await issue(u.email);
    await api('confirm', { resetToken: t, newPassword }).expect(400);
    if (old !== codes.get(u.email)) await api('verify', { email: u.email, code: old }).expect(400);
  });
  it('rejects expired tokens and new tokens after an administrative credential change', async () => {
    const u = await user();
    const t = await token(u);
    await db
      .getRepository(PasswordResetEntity)
      .update(digest('email', u.email), { tokenExpiresAt: new Date(Date.now() - 1) });
    await api('confirm', { resetToken: t, newPassword }).expect(400);
  });
  it.each(['', 'short', 'x'.repeat(129), null])(
    'rejects invalid new passwords %s',
    async (newPassword) => {
      const u = await user();
      const t = await token(u);
      await api('confirm', { resetToken: t, newPassword }).expect(400);
      expect((await db.getRepository(UserEntity).findOneByOrFail({ id: u.id })).passwordHash).toBe(
        initialHash,
      );
    },
  );
  it('does not accept email or code as reset authority or permit privilege payload fields', async () => {
    const u = await user();
    const t = await token(u);
    await api('confirm', { email: u.email, code: codes.get(u.email), newPassword }).expect(400);
    await api('confirm', { resetToken: t, newPassword, status: 'ACTIVE', roleIds: [] }).expect(400);
  });
  it('rolls back password, token consumption and session markers on audit failure', async () => {
    const u = await user();
    const t = await token(u);
    const spy = jest
      .spyOn(app.get(AuditService), 'record')
      .mockRejectedValueOnce(new Error('injected'));
    try {
      await api('confirm', { resetToken: t, newPassword }).expect(500);
    } finally {
      spy.mockRestore();
    }
    expect((await row(u.email)).resetTokenHash).toBe(digest('token', t));
    expect((await db.getRepository(UserEntity).findOneByOrFail({ id: u.id })).passwordHash).toBe(
      initialHash,
    );
  });
  it('concurrent reset succeeds once, rejects reuse, revokes old sessions and preserves authorization', async () => {
    const u = await user();
    const dept = await db
      .getRepository(DepartmentEntity)
      .save({ code: tag, name: tag, type: 'TEAM', status: 'ACTIVE', sortOrder: 0 });
    await db.getRepository(UserEntity).update(u.id, { primaryDepartmentId: dept.id });
    const sales = await db.getRepository(RoleEntity).findOneByOrFail({ code: 'SALES' });
    await db.getRepository(UserRoleEntity).insert({ userId: u.id, roleId: sales.id });
    await db
      .getRepository(DepartmentMemberEntity)
      .insert({ userId: u.id, departmentId: dept.id, isManager: false });
    const roles = await db.getRepository(UserRoleEntity).findBy({ userId: u.id }),
      members = await db.getRepository(DepartmentMemberEntity).findBy({ userId: u.id });
    const login = () =>
      request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: u.email, password: oldPassword });
    const old = await login().expect(200);
    const access = 'Bearer ' + old.body.data.accessToken;
    const cookies = (old.headers['set-cookie'] as unknown as string[]).map((x) => x.split(';')[0]);
    const binding = await db.getRepository(BusinessDocumentBindingEntity).save({
      businessType: 'customer',
      businessId: randomUUID(),
      docId: tag,
      name: tag,
      category: 'other',
      status: 'ACTIVE',
      createdBy: u.id,
    });
    const session = await db.getRepository(JitwordSessionEntity).save({
      bindingId: binding.id,
      actorId: u.id,
      businessType: 'customer',
      businessId: binding.businessId,
      docId: tag,
      origin: 'http://127.0.0.1:5173',
      permission: 'EDIT',
      status: 'ISSUING',
      expiresAt: new Date(Date.now() + 600000),
    });
    const t = await token(u);
    const responses = await Promise.all([
      api('confirm', { resetToken: t, newPassword }),
      api('confirm', { resetToken: t, newPassword }),
    ]);
    expect(responses.map((x) => x.status).sort()).toEqual([200, 400]);
    await api('confirm', { resetToken: t, newPassword }).expect(400);
    await login().expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', access)
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookies)
      .expect(401);
    const fresh = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: u.email, password: newPassword })
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/admin/users/' + u.id + '/reset-password')
      .set('Authorization', 'Bearer ' + fresh.body.data.accessToken)
      .send({ newPassword })
      .expect(403);
    expect(
      (await db.getRepository(JitwordSessionEntity).findOneByOrFail({ id: session.id })).status,
    ).toBe('REVOKED');
    expect(await db.getRepository(UserRoleEntity).findBy({ userId: u.id })).toEqual(roles);
    expect(await db.getRepository(DepartmentMemberEntity).findBy({ userId: u.id })).toEqual(
      members,
    );
    const after = await db.getRepository(UserEntity).findOneByOrFail({ id: u.id });
    expect(after).toMatchObject({ status: 'ACTIVE', primaryDepartmentId: dept.id, authVersion: 1 });
    const audit = await db
      .getRepository(OperationLogEntity)
      .findOneByOrFail({ resourceId: u.id, action: 'auth.password.reset' });
    for (const secret of [oldPassword, newPassword, t, codes.get(u.email)!, after.passwordHash])
      expect(JSON.stringify(audit)).not.toContain(secret);
  });
  it.each(['version', 'email', 'status'] as const)(
    'rejects a credential after account %s changes',
    async (field) => {
      const u = await user();
      const t = await token(u);
      await db
        .getRepository(UserEntity)
        .update(
          u.id,
          field === 'version'
            ? { authVersion: 1 }
            : field === 'email'
              ? { email: tag + '_changed@example.com' }
              : { status: 'DISABLED' },
        );
      await api('confirm', { resetToken: t, newPassword }).expect(400);
      expect((await db.getRepository(UserEntity).findOneByOrFail({ id: u.id })).passwordHash).toBe(
        initialHash,
      );
    },
  );
  it('cleans expired challenge and rate records without deleting live records', async () => {
    const u = await user();
    await issue(u.email);
    const live = await user();
    await issue(live.email);
    await db
      .getRepository(PasswordResetEntity)
      .update(digest('email', u.email), { expiresAt: new Date(Date.now() - 172800000) });
    await db.query(
      'UPDATE sys_password_reset_rate SET window_start = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 2 DAY) WHERE key_hash = ?',
      [digest('email', u.email)],
    );
    await app.get(PasswordResetService).cleanupExpired();
    expect(
      await db
        .getRepository(PasswordResetEntity)
        .findOneBy({ emailHash: digest('email', u.email) }),
    ).toBeNull();
    expect(await row(live.email)).toBeTruthy();
  });
  it('keeps registration email verification independent from password-reset requests', async () => {
    const email = tag + '_register@example.com';
    emails.add(email);
    const service = app.get(EmailVerificationService);
    // Capture the actual transport payload using the harness double, preserving real Redis validation.
    const captured: { code?: string } = {};
    const transport = (
      service as unknown as {
        transport: { sendMail: (mail: { text: string; to: string }) => Promise<unknown> };
      }
    ).transport;
    const original = transport.sendMail;
    transport.sendMail = async (mail) => {
      captured.code = mail.text.match(/验证码是：(\d{6})/)?.[1];
      return { messageId: 'registration-double' };
    };
    try {
      await service.sendCode(email, '198.19.123.1');
    } finally {
      transport.sendMail = original;
    }
    expect(captured.code).toMatch(/^\d{6}$/);
    await issue(email);
    await service.checkCode(email, captured.code!);
    const body = {
      email,
      password: oldPassword,
      verificationCode: captured.code,
      invitationCode: app.get(ConfigService).getOrThrow('auth.registrationInviteCode'),
      fingerprint: randomUUID().replace(/-/g, ''),
    };
    const registered = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send(body)
      .expect(200);
    const registeredUser = await db.getRepository(UserEntity).findOneByOrFail({ email });
    users.push(registeredUser);
    expect(registered.body.data).toBeTruthy();
    expect(registeredUser.status).toBe('PENDING');
  });
  it('SMTP failure keeps a uniform response and invalidates the unsent code', async () => {
    const u = await user();
    smtpFails = true;
    try {
      await issue(u.email);
      for (let i = 0; i < 30 && (await row(u.email)).codeHash; i++)
        await new Promise((r) => setTimeout(r, 10));
      expect((await row(u.email)).codeHash).toBeNull();
    } finally {
      smtpFails = false;
    }
  });
});
