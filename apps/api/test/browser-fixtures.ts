/** Explicit isolated browser fixtures. Never run against development or production. */
import { createTestApp, createTestUser } from './test-app';
import { seedCrm } from '../src/database/seeds/seed-crm';
import { seedFinance } from '../src/database/seeds/seed-finance';
import { DepartmentEntity } from '../src/database/entities/department.entity';
import { RoleEntity } from '../src/database/entities/role.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { UserEntity } from '../src/database/entities/user.entity';
async function fixtures() {
  if (process.env.DB_DATABASE !== 'doccrm_test' || process.env.NODE_ENV !== 'test')
    throw new Error('Browser fixtures require NODE_ENV=test and DB_DATABASE=doccrm_test');
  if (!process.env.SEED_ADMIN_PASSWORD) throw new Error('Missing isolated fixture password');
  const c = await createTestApp();
  try {
    await c.rbacSeed.seedDefaults();
    await seedCrm(c.dataSource);
    await seedFinance(c.dataSource);
    const department = await c.dataSource
      .getRepository(DepartmentEntity)
      .save({ name: '隔离测试销售部', code: 'BROWSER_TEST', type: 'DEPARTMENT', status: 'ACTIVE' });
    for (const [email, name, roleCode] of [
      ['admin@approval.test', '测试管理员', 'SYS_ADMIN'],
      ['sales.demo@doccrm.local', '测试申请人', 'SALES'],
      ['first@approval.test', '审批人一', 'SALES_MANAGER'],
      ['second@approval.test', '审批人二', 'SALES_MANAGER'],
      ['outsider@approval.test', '无关用户', 'SALES'],
    ]) {
      const u = await createTestUser(c, email, process.env.SEED_ADMIN_PASSWORD, name);
      await c.dataSource
        .getRepository(UserEntity)
        .update(u.id, { primaryDepartmentId: department.id });
      const role = await c.dataSource.getRepository(RoleEntity).findOneByOrFail({ code: roleCode });
      await c.dataSource.getRepository(UserRoleEntity).insert({ userId: u.id, roleId: role.id });
    }
    console.log('Isolated browser accounts ready in doccrm_test; no development records created');
  } finally {
    await c.app.close();
  }
}
fixtures().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Browser fixture setup failed');
  process.exitCode = 1;
});
