import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AuthUser } from '@doccrm/shared';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { GraphService } from '../src/graph/graph.module';
import { QueueService } from '../src/queue/queue.module';
import { RedisService } from '../src/redis/redis.module';
import { DataScopeService } from '../src/rbac/data-scope.service';
import { PermissionService } from '../src/rbac/permission.service';
import { RbacSeedService } from '../src/rbac/rbac-seed.service';
import { PasswordService } from '../src/users/password.service';
import { UsersService } from '../src/users/users.service';
import { JitwordClient } from '../src/jitword/jitword.client';
import { EmailVerificationService } from '../src/auth/email-verification.service';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

export interface TestContext {
  app: INestApplication;
  dataSource: DataSource;
  redis: RedisService;
  graph: GraphService;
  queue: QueueService;
  users: UsersService;
  passwords: PasswordService;
  rbacSeed: RbacSeedService;
  permissions: PermissionService;
  dataScopes: DataScopeService;
}

export interface TestAppOverrides {
  jitwordClient?: Partial<JitwordClient>;
  realEmailVerification?: boolean;
}

export async function createTestApp(overrides: TestAppOverrides = {}): Promise<TestContext> {
  if (
    process.env.NODE_ENV !== 'test' ||
    process.env.DB_DATABASE !== 'doccrm_test' ||
    process.env.REDIS_DB !== '1'
  )
    throw new Error('Integration tests require isolated doccrm_test / Redis 1');
  const builder = Test.createTestingModule({
    imports: [AppModule],
  });
  if (overrides.jitwordClient)
    builder.overrideProvider(JitwordClient).useValue(overrides.jitwordClient);
  if (!overrides.realEmailVerification)
    builder.overrideProvider(EmailVerificationService).useValue({
      sendCode: async () => ({ sent: true, expiresInSeconds: 600, resendAfterSeconds: 60 }),
      verifyCode: async () => undefined,
      checkCode: async () => undefined,
    });
  const moduleRef = await builder.compile();

  const app = moduleRef.createNestApplication({ logger: false });
  configureApp(app);
  const dataSource = app.get(DataSource);
  try {
    if (dataSource.options.database !== 'doccrm_test')
      throw new Error('Refuse migrations outside isolated doccrm_test');
    await dataSource.runMigrations();
    await resetDatabase(dataSource);
    const config = app.get(ConfigService);
    if (config.get<number>('redis.db') !== 1) throw new Error('Test Redis reset requires DB 1');
    const resetClient = new Redis({
      host: config.getOrThrow<string>('redis.host'),
      port: config.getOrThrow<number>('redis.port'),
      password: config.getOrThrow<string>('redis.password'),
      db: 1,
      maxRetriesPerRequest: 1,
    });
    try {
      await resetClient.flushdb();
    } finally {
      await resetClient.quit();
    }
    // Register repeat jobs only after the reset. Flushing after app.init deleted
    // Bull schedules and made the browser harness miss real background sync.
    await app.init();
  } catch (error) {
    await app.close();
    throw error;
  }

  const context: TestContext = {
    app,
    dataSource,
    redis: app.get(RedisService),
    graph: app.get(GraphService),
    queue: app.get(QueueService),
    users: app.get(UsersService),
    passwords: app.get(PasswordService),
    rbacSeed: app.get(RbacSeedService),
    permissions: app.get(PermissionService),
    dataScopes: app.get(DataScopeService),
  };

  return context;
}

export async function resetDatabase(dataSource: DataSource): Promise<void> {
  if (dataSource.options.database !== 'doccrm_test')
    throw new Error('Refuse to reset non-test database');
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  try {
    await runner.startTransaction();
    await runner.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const table of [
      'crm_document_comment',
      'crm_document_snapshot',
      'crm_document_save_request',
      'crm_document_save_state',
      'graph_rebuild',
      'graph_outbox',
      'm6_reassign_repair_backup',
      'contract_amendment',
      'delivery_handover',
      'customer_success_plan',
      'service_ticket_attachment',
      'service_ticket_record',
      'service_ticket',
      'delivery_milestone',
      'delivery_project',
      'graph_projection_lock',
      'ai_task_suggestion',
      'ai_task_creation',
      'ai_action_draft',
      'ai_run',
      'ai_conversation',
      'ai_call_log',
      'ai_provider',
      'document_chunk',
      'local_document',
      'biz_jitword_session',
      'biz_document_binding_source',
      'biz_document_binding',
      'approval_action',
      'approval_task',
      'approval_instance',
      'approval_template_node',
      'approval_template',
      'sys_notification',
      'payment_receipt',
      'payment_plan',
      'contract_revision',
      'contract',
      'quote_revision',
      'quote',
      'activity',
      'task',
      'opportunity',
      'lead',
      'contact',
      'customer',
      'sys_data_share',
      'sys_role_data_scope',
      'sys_role_permission',
      'sys_user_role',
      'sys_permission',
      'sys_role',
      'sys_department_member',
      'sys_department',
      'sys_operation_log',
      'sys_refresh_token',
      'sys_registration_device_use',
      'sys_user',
    ]) {
      await runner.query('DELETE FROM `' + table + '`');
    }
    await runner.query('SET FOREIGN_KEY_CHECKS = 1');
    await runner.commitTransaction();
  } catch (error) {
    if (runner.isTransactionActive) await runner.rollbackTransaction();
    throw error;
  } finally {
    await runner.query('SET FOREIGN_KEY_CHECKS = 1');
    await runner.release();
  }
}

export async function createTestUser(
  context: TestContext,
  email: string,
  password: string,
  displayName = '测试用户',
): Promise<AuthUser> {
  const passwordHash = await context.passwords.hash(password);
  const user = await context.users.create({
    email,
    passwordHash,
    displayName,
  });

  return context.users.toAuthUser(user);
}

export async function closeTestApp(context: TestContext): Promise<void> {
  await resetDatabase(context.dataSource);
  await context.redis.flushCurrentDatabase();
  await context.app.close();
}
