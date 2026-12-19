import './setup-env';
import { createTestApp, createTestUser, closeTestApp } from './test-app';
import { seedCrm } from '../src/database/seeds/seed-crm';
import { seedFinance } from '../src/database/seeds/seed-finance';
import { RoleEntity } from '../src/database/entities/role.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { GraphService } from '../src/graph/graph.module';
async function start() {
  if (process.env.DB_DATABASE !== 'doccrm_test' || process.env.NODE_ENV !== 'test')
    throw new Error('Isolated database required');
  const context = await createTestApp();
  const admin = await createTestUser(
    context,
    'ai-browser-admin@doccrm.test',
    'Ai-Browser-Synthetic-123!',
    '测试管理员',
  );
  await context.rbacSeed.seedDefaults(admin.email);
  await seedCrm(context.dataSource);
  await seedFinance(context.dataSource);
  const owner = await createTestUser(
    context,
    'ai-browser-owner@doccrm.test',
    'Ai-Browser-Synthetic-123!',
    '测试销售',
  );
  const role = await context.dataSource
    .getRepository(RoleEntity)
    .findOneByOrFail({ code: 'SALES' });
  await context.dataSource
    .getRepository(UserRoleEntity)
    .insert({ userId: owner.id, roleId: role.id });
  await context.app.get(GraphService).execute('MATCH (n:DocCRMEntity) DETACH DELETE n');
  await context.app.listen(0, '127.0.0.1');
  console.log(
    'AI_GRAPH_BROWSER_READY=' + (context.app.getHttpServer().address() as { port: number }).port,
  );
  let closing = false;
  const stop = async () => {
    if (closing) return;
    closing = true;
    await context.app.get(GraphService).execute('MATCH (n:DocCRMEntity) DETACH DELETE n');
    await closeTestApp(context);
    process.exit(0);
  };
  process.on('message', (message) => {
    if (message === 'shutdown') void stop();
  });
  process.on('SIGTERM', () => void stop());
  process.on('SIGINT', () => void stop());
}
void start().catch(() => {
  console.error('Isolated AI/graph browser API failed');
  process.exit(1);
});
