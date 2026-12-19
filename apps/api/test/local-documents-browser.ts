import './setup-env';
import { createTestApp, createTestUser, closeTestApp } from './test-app';
import { seedCrm } from '../src/database/seeds/seed-crm';
import { RoleEntity } from '../src/database/entities/role.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';

async function start() {
  if (process.env.DB_DATABASE !== 'doccrm_test' || process.env.NODE_ENV !== 'test')
    throw new Error('Document browser fixtures require isolated test database');
  const context = await createTestApp();
  await context.rbacSeed.seedDefaults();
  await seedCrm(context.dataSource);
  const role = await context.dataSource
    .getRepository(RoleEntity)
    .findOneByOrFail({ code: 'SALES' });
  for (const email of ['document-owner@doccrm.test', 'document-outsider@doccrm.test']) {
    const user = await createTestUser(
      context,
      email,
      'Document-Browser-Synthetic-123!',
      '文档测试用户',
    );
    await context.dataSource
      .getRepository(UserRoleEntity)
      .insert({ userId: user.id, roleId: role.id });
  }
  await context.app.listen(0, '127.0.0.1');
  const address = context.app.getHttpServer().address() as { port: number };
  console.log('DOCUMENT_BROWSER_API_READY=' + address.port);
  let closing = false;
  const stop = async () => {
    if (closing) return;
    closing = true;
    await closeTestApp(context);
    process.exit(0);
  };
  process.on('SIGTERM', () => void stop());
  process.on('SIGINT', () => void stop());
  process.on('message', (message) => {
    if (message === 'shutdown') void stop();
  });
}
start().catch((error: unknown) => {
  console.error(
    'Isolated document browser API failed: ' +
      (error instanceof Error ? error.name : 'UnknownError'),
  );
  process.exit(1);
});
