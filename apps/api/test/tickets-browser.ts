import './setup-env';
import { createTestApp, createTestUser, closeTestApp } from './test-app';
import { seedCrm } from '../src/database/seeds/seed-crm';
import { seedFinance } from '../src/database/seeds/seed-finance';
import { RoleEntity } from '../src/database/entities/role.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { UserEntity } from '../src/database/entities/user.entity';
import { DepartmentEntity } from '../src/database/entities/department.entity';
import { RoleDataScopeEntity } from '../src/database/entities/role-data-scope.entity';
async function start() {
  if (process.env.DB_DATABASE !== 'doccrm_test' || process.env.NODE_ENV !== 'test')
    throw new Error('Isolated database required');
  const context = await createTestApp();
  await context.rbacSeed.seedDefaults();
  await seedCrm(context.dataSource);
  await seedFinance(context.dataSource);
  const department = await context.dataSource
    .getRepository(DepartmentEntity)
    .save(
      Object.assign(new DepartmentEntity(), {
        name: '工单浏览器测试组',
        code: 'TICKET_BROWSER',
        type: 'DEPARTMENT',
        status: 'ACTIVE',
      }),
    );
  const role = await context.dataSource
    .getRepository(RoleEntity)
    .findOneByOrFail({ code: 'SALES' });
  for (const name of ['owner', 'other']) {
    const user = await createTestUser(
      context,
      name + '@ticket-browser.test',
      'Ticket-Browser-Synthetic-123!',
      name === 'owner' ? '测试销售' : '测试接收人',
    );
    await context.dataSource
      .getRepository(UserEntity)
      .update(user.id, { primaryDepartmentId: department.id });
    await context.dataSource
      .getRepository(UserRoleEntity)
      .insert({ roleId: role.id, userId: user.id });
  }
  for (const resource of ['customer', 'contact', 'contract'])
    await context.dataSource
      .getRepository(RoleDataScopeEntity)
      .update(
        { roleId: role.id, resourceCode: resource, action: 'read' },
        { scopeType: 'DEPARTMENT', includeDescendants: false },
      );
  await context.app.listen(0, '127.0.0.1');
  console.log(
    'TICKETS_BROWSER_READY=' + (context.app.getHttpServer().address() as { port: number }).port,
  );
  let closing = false;
  const stop = async () => {
    if (closing) return;
    closing = true;
    await closeTestApp(context);
    process.exit(0);
  };
  process.on('message', (message) => {
    if (message === 'shutdown') void stop();
  });
  process.on('SIGTERM', () => void stop());
  process.on('SIGINT', () => void stop());
}
void start().catch((error) => {
  console.error(
    'Isolated ticket browser startup failed: ' +
      (error instanceof Error ? error.message : 'unknown'),
  );
  process.exit(1);
});
