import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import request from 'supertest';
import { resetHarness } from './self-password-reset-harness';
import { UsersService } from '../src/users/users.service';
import { PasswordService } from '../src/users/password.service';
import { EmailVerificationService } from '../src/auth/email-verification.service';
import { PasswordResetEntity } from '../src/database/entities/password-reset.entity';
import { UserEntity } from '../src/database/entities/user.entity';
import { RefreshTokenEntity } from '../src/database/entities/refresh-token.entity';
import { OperationLogEntity } from '../src/database/entities/operation-log.entity';
import { JitwordSessionEntity } from '../src/jitword/jitword-session.entity';
import { BusinessDocumentBindingEntity } from '../src/documents/business-document-binding.entity';
async function main() {
  const { app, db } = await resetHarness();
  let id: string | undefined;
  let emailHash: string | undefined;
  const email = process.env.DOCCRM_SMTP_TEST_EMAIL;
  const inputPath = process.env.DOCCRM_SMTP_CODE_FILE;
  if (!email || !inputPath) {
    await app.close();
    throw new Error('DOCCRM_SMTP_TEST_EMAIL and DOCCRM_SMTP_CODE_FILE required');
  }
  const tag = 'smtpreset_' + randomUUID().slice(0, 8);
  const oldPassword = randomBytes(24).toString('base64url'),
    newPassword = randomBytes(24).toString('base64url');
  try {
    if (await db.getRepository(UserEntity).findOne({ where: { email }, withDeleted: true }))
      throw new Error('Test mailbox already belongs to a test-database user; refuse to change it');
    const user = await app
      .get(UsersService)
      .create({
        email,
        username: tag,
        displayName: tag,
        passwordHash: await app.get(PasswordService).hash(oldPassword),
      });
    id = user.id;
    const binding = await db
      .getRepository(BusinessDocumentBindingEntity)
      .save({
        businessType: 'customer',
        businessId: randomUUID(),
        docId: tag,
        name: tag,
        category: 'other',
        status: 'ACTIVE',
        createdBy: id,
      });
    const session = await db
      .getRepository(JitwordSessionEntity)
      .save({
        bindingId: binding.id,
        actorId: id,
        businessType: 'customer',
        businessId: binding.businessId,
        docId: tag,
        origin: 'http://127.0.0.1:5173',
        permission: 'EDIT',
        status: 'ISSUING',
        expiresAt: new Date(Date.now() + 600000),
      });
    const old = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: oldPassword })
      .expect(200);
    const access = 'Bearer ' + old.body.data.accessToken,
      cookies = (old.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]);
    const mail = app.get(EmailVerificationService),
      original = mail.sendPasswordResetCode.bind(mail);
    let sentResolve!: () => void, sentReject!: (e: Error) => void;
    const sent = new Promise<void>((resolve, reject) => {
      sentResolve = resolve;
      sentReject = reject;
    });
    mail.sendPasswordResetCode = async (to, code) => {
      try {
        await original(to, code);
        sentResolve();
      } catch {
        sentReject(new Error('SMTP send failed'));
        throw new Error('SMTP send failed');
      }
    };
    await request(app.getHttpServer())
      .post('/api/v1/auth/password-reset/request')
      .send({ email })
      .expect(200);
    const stored = await db.getRepository(PasswordResetEntity).findOneByOrFail({ userId: id });
    emailHash = stored.emailHash;
    await sent;
    console.log('SMTP_ACCEPTED_WAITING_FOR_INBOX_CODE');
    const deadline = Date.now() + 570000;
    while (!existsSync(inputPath)) {
      if (Date.now() > deadline) throw new Error('Inbox verification timed out');
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    const code = readFileSync(inputPath, 'utf8').trim();
    unlinkSync(inputPath);
    if (!/^\d{6}$/.test(code)) throw new Error('Invalid inbox code format');
    const verified = await request(app.getHttpServer())
      .post('/api/v1/auth/password-reset/verify')
      .send({ email, code })
      .expect(200);
    console.log('PASS real inbox code verified');
    await request(app.getHttpServer())
      .post('/api/v1/auth/password-reset/confirm')
      .send({ resetToken: verified.body.data.resetToken, newPassword })
      .expect(200);
    console.log('PASS real SMTP password reset completed');
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: newPassword })
      .expect(200);
    console.log('PASS new password login');
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: oldPassword })
      .expect(401);
    console.log('PASS old password rejected');
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', access)
      .expect(401);
    console.log('PASS old Access Token rejected');
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookies)
      .expect(401);
    console.log('PASS old Refresh Token rejected');
    if (
      (await db.getRepository(JitwordSessionEntity).findOneByOrFail({ id: session.id })).status !==
      'REVOKED'
    )
      throw new Error('Local document session still active');
    console.log('PASS stored JitWord issuing session revoked; remote ticket not exercised');
  } finally {
    if (id) {
      await db.getRepository(JitwordSessionEntity).delete({ actorId: id });
      await db.getRepository(BusinessDocumentBindingEntity).delete({ createdBy: id });
      await db.getRepository(RefreshTokenEntity).delete({ userId: id });
      await db.getRepository(OperationLogEntity).delete({ resourceId: id });
      await db.getRepository(PasswordResetEntity).delete({ userId: id });
      await db.getRepository(UserEntity).delete(id);
      if (emailHash)
        await db.query('DELETE FROM sys_password_reset_rate WHERE key_hash = ?', [emailHash]);
      console.log('CLEANED_ONLY_OWN_TEST_FIXTURES');
    }
    await app.close();
  }
}
main().catch(() => {
  console.error('LIVE_ACCEPTANCE_FAILED (details intentionally exclude credentials)');
  process.exitCode = 1;
});
