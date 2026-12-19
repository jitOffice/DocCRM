import './setup-env';
import { createTestApp, createTestUser, closeTestApp } from './test-app';
import { seedCrm } from '../src/database/seeds/seed-crm';
import { seedFinance } from '../src/database/seeds/seed-finance';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { UserEntity } from '../src/database/entities/user.entity';
import { RoleEntity } from '../src/database/entities/role.entity';
import { DepartmentEntity } from '../src/database/entities/department.entity';
import { PermissionEntity } from '../src/database/entities/permission.entity';
import { RolePermissionEntity } from '../src/database/entities/role-permission.entity';
import { RoleDataScopeEntity } from '../src/database/entities/role-data-scope.entity';
async function main() {
  const c = await createTestApp();
  await c.rbacSeed.seedDefaults();
  await seedCrm(c.dataSource);
  await seedFinance(c.dataSource);
  const dept = await c.dataSource
    .getRepository(DepartmentEntity)
    .save({
      name: '七类角色隔离验证部门',
      code: 'M6_BROWSER',
      type: 'DEPARTMENT',
      status: 'ACTIVE',
    });
  const service = await c.dataSource
    .getRepository(RoleEntity)
    .save({ code: 'M6_TEST_SERVICE', name: '隔离验证服务人员', status: 'ACTIVE', isSystem: false });
  for (const p of await c.dataSource.getRepository(PermissionEntity).find())
    if (p.code.startsWith('ops:ticket:') || p.code === 'crm:customer:read')
      await c.dataSource
        .getRepository(RolePermissionEntity)
        .insert({ roleId: service.id, permissionId: p.id });
  for (const resourceCode of ['ticket', 'customer'])
    for (const action of ['read', 'create', 'update', 'assign', 'accept', 'close', 'feedback'])
      await c.dataSource
        .getRepository(RoleDataScopeEntity)
        .insert({
          roleId: service.id,
          resourceCode,
          action,
          scopeType: 'SELF',
          includeDescendants: false,
        });
  for (const code of [
    'SYS_ADMIN',
    'SALES',
    'SALES_MANAGER',
    'FINANCE',
    'DELIVERY',
    'CUSTOMER_SUCCESS',
    'M6_TEST_SERVICE',
  ]) {
    const user = await createTestUser(
      c,
      code.toLowerCase() + '@m6-browser.test',
      'M6-Browser-Synthetic-2026!',
      code,
    );
    await c.dataSource.getRepository(UserEntity).update(user.id, { primaryDepartmentId: dept.id });
    const role = await c.dataSource.getRepository(RoleEntity).findOneByOrFail({ code });
    await c.dataSource.getRepository(UserRoleEntity).insert({ userId: user.id, roleId: role.id });
  }
  await c.app.listen(0, '127.0.0.1');
  console.log('M6_ROLES_READY=' + c.app.getHttpServer().address().port);
  let closing = false;
  const stop = async () => {
    if (closing) return;
    closing = true;
    await closeTestApp(c);
    process.exit(0);
  };
  process.on('message', (m) => {
    if (m === 'shutdown') void stop();
  });
  process.on('SIGTERM', () => void stop());
}
void main().catch((e) => {
  console.error(e instanceof Error ? e.message : 'Isolated browser startup failed');
  process.exit(1);
});
