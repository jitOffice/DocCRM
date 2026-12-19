import 'reflect-metadata';
import { loadEnvironmentFiles } from '../../config/load-env';
import { validateEnvironment } from '../../config/env.validation';
import { AppDataSource } from '../data-source';
import { RbacSeedService } from '../../rbac/rbac-seed.service';

async function seedRbac(): Promise<void> {
  loadEnvironmentFiles();
  const env = validateEnvironment(process.env as Record<string, unknown>);

  await AppDataSource.initialize();

  try {
    const service = new RbacSeedService(AppDataSource);
    const summary = await service.seedDefaults(env.SEED_ADMIN_EMAIL);

    console.log(
      [
        `权限新增: ${summary.permissionsCreated}`,
        `角色新增: ${summary.rolesCreated}`,
        `角色权限关联新增: ${summary.rolePermissionsCreated}`,
        `数据范围新增: ${summary.roleDataScopesCreated}`,
        `管理员角色关联: ${summary.adminLinked ? summary.adminEmail : '未找到管理员账户'}`,
      ].join(' | '),
    );
  } finally {
    await AppDataSource.destroy();
  }
}

seedRbac().catch((error: unknown) => {
  console.error('RBAC 初始化失败', error);
  process.exitCode = 1;
});
