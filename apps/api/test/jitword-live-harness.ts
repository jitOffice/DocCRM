/** Explicit live vendor harness. CRM fixtures stay in doccrm_test / Redis 1. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'dotenv';
import { readJitwordConfiguration } from '../src/config/jitword.config';
import { JitwordClient } from '../src/jitword/jitword.client';
async function main() {
  if (process.env.DOCCRM_JITWORD_LIVE !== 'true')
    throw Error('Explicit DOCCRM_JITWORD_LIVE=true required');
  const config = readJitwordConfiguration({
    ...parse(readFileSync(resolve(__dirname, '../../../.env'))),
    ...process.env,
  });
  if (!config.enabled) throw Error('JitWord is disabled');
  await import('./setup-env');
  const { onlineDocumentsFixture } = await import('./helpers/online-documents.fixture');
  const { UserRoleEntity } = await import('../src/database/entities/user-role.entity');
  const { JitwordSessionService } = await import('../src/jitword/jitword-session.service');
  let unavailable = false;
  const transport: typeof fetch = async (...args) => {
    if (unavailable) throw Error('Simulated vendor outage');
    const response = await fetch(...args);
    console.log('VENDOR_STATUS ' + new URL(String(args[0])).pathname + ' ' + response.status);
    return response;
  };
  const f = await onlineDocumentsFixture(new JitwordClient(config, transport));
  await f.context.app.listen(0, '127.0.0.1');
  const port = (f.context.app.getHttpServer().address() as { port: number }).port;
  const request = (await import('supertest')).default;
  const opportunity = await request(f.context.app.getHttpServer())
    .post('/api/v1/opportunities')
    .set('Authorization', 'Bearer ' + f.tokens[0])
    .send({ name: 'JitWord 终态隔离验证', customerId: f.customerId })
    .expect(201);
  process.send?.({
    opportunityId: opportunity.body.data.id,
    type: 'ready',
    port,
    customerId: f.customerId,
    emails: f.users.map((u) => u.email),
    password: f.password,
  });
  process.on('message', (command: string) => {
    void (async () => {
      if (command === 'terminal') {
        const { CrmService } = await import('../src/crm/crm.service');
        await f.context.app
          .get(CrmService)
          .stage(
            opportunity.body.data.id,
            { stage: 'LOST', reason: '隔离测试验证终态文档只读' },
            f.users[0].id,
          );
        process.send?.({ type: 'terminal' });
      }
      if (command === 'unavailable' || command === 'available') {
        unavailable = command === 'unavailable';
        process.send?.({ type: command });
      }
      if (command === 'revoke') {
        await f.context.dataSource.getRepository(UserRoleEntity).delete({ userId: f.users[0].id });
        await f.context.dataSource
          .getRepository(UserRoleEntity)
          .insert({ userId: f.users[0].id, roleId: f.roles[0].id });
        await f.context.app
          .get(JitwordSessionService)
          .revokeForUser(f.users[0].id, 'LIVE_TEST_UPDATE_REVOKED');
        process.send?.({ type: 'revoked' });
      }
      if (command === 'shutdown') {
        await f.context.app.close();
        process.exit(0);
      }
    })().catch((error: unknown) => {
      process.send?.({
        type: 'error',
        error: error instanceof Error ? error.name : 'UnknownError',
      });
    });
  });
}
main().catch((error: unknown) => {
  console.error(
    'Live harness failed: ' + (error instanceof Error ? error.message : 'UnknownError'),
  );
  process.exit(1);
});
