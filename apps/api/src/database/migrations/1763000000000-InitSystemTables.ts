import type { MigrationInterface, QueryRunner } from 'typeorm';

export class InitSystemTables1763000000000 implements MigrationInterface {
  name = 'InitSystemTables1763000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`sys_user\` (
        \`id\` varchar(36) NOT NULL,
        \`email\` varchar(191) NOT NULL,
        \`password_hash\` varchar(255) NOT NULL,
        \`display_name\` varchar(100) NOT NULL,
        \`status\` varchar(20) NOT NULL DEFAULT 'active',
        \`last_login_at\` datetime(6) NULL,
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        \`deleted_at\` datetime(6) NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_sys_user_email\` (\`email\`),
        KEY \`idx_sys_user_status\` (\`status\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await queryRunner.query(`
      CREATE TABLE \`sys_refresh_token\` (
        \`id\` varchar(36) NOT NULL,
        \`user_id\` varchar(36) NOT NULL,
        \`family_id\` varchar(36) NOT NULL,
        \`token_hash\` char(64) NOT NULL,
        \`expires_at\` datetime(6) NOT NULL,
        \`revoked_at\` datetime(6) NULL,
        \`replaced_by_token_id\` varchar(36) NULL,
        \`created_by_ip\` varchar(64) NULL,
        \`user_agent\` varchar(512) NULL,
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_refresh_token_hash\` (\`token_hash\`),
        KEY \`idx_refresh_token_user\` (\`user_id\`),
        KEY \`idx_refresh_token_family\` (\`family_id\`),
        KEY \`idx_refresh_token_expires\` (\`expires_at\`),
        CONSTRAINT \`fk_refresh_token_user\`
          FOREIGN KEY (\`user_id\`) REFERENCES \`sys_user\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await queryRunner.query(`
      CREATE TABLE \`sys_operation_log\` (
        \`id\` varchar(36) NOT NULL,
        \`user_id\` varchar(36) NULL,
        \`action\` varchar(64) NOT NULL,
        \`resource_type\` varchar(64) NULL,
        \`resource_id\` varchar(64) NULL,
        \`ip\` varchar(64) NULL,
        \`user_agent\` varchar(512) NULL,
        \`trace_id\` varchar(64) NULL,
        \`metadata\` json NULL,
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        KEY \`idx_operation_log_user_created\` (\`user_id\`, \`created_at\`),
        KEY \`idx_operation_log_action\` (\`action\`),
        KEY \`idx_operation_log_created\` (\`created_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS `sys_operation_log`');
    await queryRunner.query('DROP TABLE IF EXISTS `sys_refresh_token`');
    await queryRunner.query('DROP TABLE IF EXISTS `sys_user`');
  }
}
