import 'reflect-metadata';
import { loadEnvironmentFiles } from '../../config/load-env';
import { validateEnvironment } from '../../config/env.validation';
import { PasswordService } from '../../users/password.service';
import { AppDataSource } from '../data-source';
import { UserEntity } from '../entities/user.entity';

async function seedAdmin(): Promise<void> {
  loadEnvironmentFiles();
  const env = validateEnvironment(process.env as Record<string, unknown>);

  if (!env.SEED_ADMIN_PASSWORD) {
    throw new Error('SEED_ADMIN_PASSWORD 未配置，拒绝创建空密码管理员');
  }

  const email = env.SEED_ADMIN_EMAIL.trim().toLowerCase();
  const passwordService = new PasswordService();

  await AppDataSource.initialize();

  try {
    const repository = AppDataSource.getRepository(UserEntity);
    const existing = await repository.findOne({ where: { email } });

    if (existing) {
      if (!env.SEED_ADMIN_RESET_PASSWORD) {
        console.log(`管理员已存在，跳过创建: ${email}`);
        return;
      }

      existing.passwordHash = await passwordService.hash(env.SEED_ADMIN_PASSWORD);
      existing.displayName = env.SEED_ADMIN_NAME;
      existing.status = 'ACTIVE';
      await repository.save(existing);
      console.log(`管理员密码已重置: ${email}`);
      return;
    }

    const passwordHash = await passwordService.hash(env.SEED_ADMIN_PASSWORD);
    await repository.save(
      repository.create({
        username: email.split('@')[0].slice(0, 64),
        email,
        passwordHash,
        displayName: env.SEED_ADMIN_NAME,
        status: 'ACTIVE',
        lastLoginAt: null,
      }),
    );

    console.log(`管理员创建成功: ${email}`);
  } finally {
    await AppDataSource.destroy();
  }
}

seedAdmin().catch((error: unknown) => {
  console.error('管理员初始化失败', error);
  process.exitCode = 1;
});
