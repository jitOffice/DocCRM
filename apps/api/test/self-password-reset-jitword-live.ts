import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { resetHarness } from './self-password-reset-harness';
import { UsersService } from '../src/users/users.service';
import { PasswordService } from '../src/users/password.service';
import { JitwordClient } from '../src/jitword/jitword.client';
import { JitwordSessionService } from '../src/jitword/jitword-session.service';
import { readJitwordConfiguration } from '../src/config/jitword.config';
import { UserEntity } from '../src/database/entities/user.entity';
import { PasswordResetEntity } from '../src/database/entities/password-reset.entity';
import { OperationLogEntity } from '../src/database/entities/operation-log.entity';
import { RefreshTokenEntity } from '../src/database/entities/refresh-token.entity';
import { JitwordSessionEntity } from '../src/jitword/jitword-session.entity';
import { BusinessDocumentBindingEntity } from '../src/documents/business-document-binding.entity';
async function main() {
  let code = '';
  const { app, db } = await resetHarness(async (mail) => {
    code = mail.text.match(/验证码：(\d{6})/)![1];
    return { messageId: 'smtp-double-remote-only' };
  });
  let userId: string | undefined;
  let emailHash: string | undefined;
  const tag = 'selfreset_live_' + randomUUID().slice(0, 8),
    origin = 'http://127.0.0.1:5173';
  const sessions = app.get(JitwordSessionService);
  try {
    const client = app.get(JitwordClient);
    assert.equal(client.status().ticketIssuanceEnabled, true);
    const user = await app
      .get(UsersService)
      .create({
        email: tag + '@example.com',
        displayName: tag,
        passwordHash: await app.get(PasswordService).hash(randomBytes(24).toString('base64url')),
      });
    userId = user.id;
    const docId =
      process.env.DOCCRM_SELF_RESET_DOC_ID ||
      (
        await client.createDocument({
          actorId: user.id,
          name: 'DocCRM password reset acceptance ' + tag,
          origin,
        })
      ).docId;
    console.log('CREATED_REMOTE_TEST_DOCUMENT ' + docId);
    const binding = await db
      .getRepository(BusinessDocumentBindingEntity)
      .save({
        businessType: 'customer',
        businessId: randomUUID(),
        docId,
        name: tag,
        category: 'other',
        status: 'ACTIVE',
        createdBy: user.id,
      });
    const issue = () =>
      sessions.issueForBinding({
        actorId: user.id,
        displayName: user.displayName,
        docId,
        bindingId: binding.id,
        businessId: binding.businessId,
        businessType: 'customer',
        origin,
        authorize: async () => 'EDIT',
      });
    const active = await issue(),
      unused = await issue();
    const config = readJitwordConfiguration(process.env);
    const exchange = (ticket: string) =>
      fetch(config.apiBaseUrl + '/embed/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticket, origin }),
        signal: AbortSignal.timeout(config.timeoutMs),
      });
    const exchanged = await exchange(active.ticket);
    console.log('REMOTE_EXCHANGE_STATUS ' + exchanged.status);
    assert.equal(exchanged.ok, true);
    const payload = (await exchanged.json()) as { code: number; data: { token: string } };
    console.log('REMOTE_EXCHANGE_CODE ' + payload.code);
    assert.equal(payload.code, 200);
    const probe = () =>
      fetch(config.apiBaseUrl + '/export/docx/' + encodeURIComponent(docId), {
        headers: { Authorization: 'Bearer ' + payload.data.token },
        signal: AbortSignal.timeout(config.timeoutMs),
      });
    const before = await probe();
    console.log('REMOTE_PROBE_BEFORE_STATUS ' + before.status);
    assert.ok(before.ok || before.status === 404);
    await before.body?.cancel();
    console.log(
      'PASS real remote JitWord ticket exchanged; empty test document export baseline recorded',
    );
    await request(app.getHttpServer())
      .post('/api/v1/auth/password-reset/request')
      .send({ email: user.email })
      .expect(200);
    emailHash = (await db.getRepository(PasswordResetEntity).findOneByOrFail({ userId: user.id }))
      .emailHash;
    const verified = await request(app.getHttpServer())
      .post('/api/v1/auth/password-reset/verify')
      .send({ email: user.email, code })
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/auth/password-reset/confirm')
      .send({
        resetToken: verified.body.data.resetToken,
        newPassword: randomBytes(24).toString('base64url'),
      })
      .expect(200);
    const after = await probe();
    assert.ok([401, 403].includes(after.status));
    await after.body?.cancel();
    console.log('PASS real remote JitWord session denied after self reset');
    const unusedAfter = await exchange(unused.ticket);
    const unusedPayload = (await unusedAfter.json()) as { code: number };
    assert.ok(!unusedAfter.ok || unusedPayload.code !== 200);
    console.log('PASS unexchanged remote JitWord ticket denied after self reset');
    for (const id of [active.sessionId, unused.sessionId])
      assert.equal(
        (await db.getRepository(JitwordSessionEntity).findOneByOrFail({ id })).status,
        'REVOKED',
      );
    console.log('PASS both remote revocations persisted before success response');
  } finally {
    if (userId) {
      await sessions.revokeForUser(userId, 'ACCEPTANCE_CLEANUP', true).catch(() => undefined);
      await db.getRepository(JitwordSessionEntity).delete({ actorId: userId });
      await db.getRepository(BusinessDocumentBindingEntity).delete({ createdBy: userId });
      await db.getRepository(PasswordResetEntity).delete({ userId });
      await db.getRepository(RefreshTokenEntity).delete({ userId });
      await db.getRepository(OperationLogEntity).delete({ resourceId: userId });
      await db.getRepository(OperationLogEntity).delete({ userId });
      await db.getRepository(UserEntity).delete(userId);
      if (emailHash)
        await db.query('DELETE FROM sys_password_reset_rate WHERE key_hash = ?', [emailHash]);
    }
    await app.close();
  }
}
main().catch((error) => {
  console.error(
    'REMOTE_LIVE_ACCEPTANCE_FAILED ' + (error instanceof Error ? error.name : 'UnknownError'),
  );
  process.exitCode = 1;
});
