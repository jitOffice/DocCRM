import type { MigrationInterface, QueryRunner } from 'typeorm';

export class M1OrganizationPermissions1763200000000 implements MigrationInterface {
  name = 'M1OrganizationPermissions1763200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`sys_user\`
        ADD COLUMN \`username\` varchar(64) NULL AFTER \`id\`,
        ADD COLUMN \`phone\` varchar(32) NULL AFTER \`display_name\`,
        ADD COLUMN \`primary_department_id\` varchar(36) NULL AFTER \`phone\`,
        ADD COLUMN \`auth_version\` int NOT NULL DEFAULT 0 AFTER \`status\`,
        MODIFY COLUMN \`status\` varchar(20) NOT NULL DEFAULT 'ACTIVE'
    `);

    await queryRunner.query(`
      UPDATE \`sys_user\`
      SET \`status\` = CASE
        WHEN \`status\` IN ('active', 'ACTIVE') THEN 'ACTIVE'
        WHEN \`status\` IN ('disabled', 'DISABLED') THEN 'DISABLED'
        WHEN \`status\` IN ('locked', 'LOCKED') THEN 'LOCKED'
        ELSE 'DISABLED'
      END
    `);

    await queryRunner.query(`
      UPDATE \`sys_user\` u
      JOIN (
        SELECT
          \`id\`,
          \`base\`,
          ROW_NUMBER() OVER (PARTITION BY \`base\` ORDER BY \`created_at\`, \`id\`) AS \`rn\`
        FROM (
          SELECT \`id\`, \`created_at\`, SUBSTRING_INDEX(\`email\`, '@', 1) AS \`base\`
          FROM \`sys_user\`
        ) AS source
      ) AS ranked ON ranked.\`id\` = u.\`id\`
      SET u.\`username\` = CASE
        WHEN ranked.\`rn\` = 1 THEN LEFT(ranked.\`base\`, 64)
        ELSE LEFT(CONCAT(LEFT(ranked.\`base\`, 47), '_', LEFT(REPLACE(u.\`id\`, '-', ''), 16)), 64)
      END
      WHERE u.\`username\` IS NULL
    `);

    await queryRunner.query(`
      ALTER TABLE \`sys_user\`
        MODIFY COLUMN \`username\` varchar(64) NOT NULL,
        ADD UNIQUE KEY \`uq_sys_user_username\` (\`username\`),
        ADD KEY \`idx_sys_user_primary_department\` (\`primary_department_id\`)
    `);

    await queryRunner.query(`
      CREATE TABLE \`sys_department\` (
        \`id\` varchar(36) NOT NULL,
        \`parent_id\` varchar(36) NULL,
        \`name\` varchar(100) NOT NULL,
        \`code\` varchar(64) NOT NULL,
        \`type\` varchar(20) NOT NULL,
        \`description\` varchar(500) NULL,
        \`sort_order\` int NOT NULL DEFAULT 0,
        \`status\` varchar(20) NOT NULL DEFAULT 'ACTIVE',
        \`leader_id\` varchar(36) NULL,
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        \`deleted_at\` datetime(6) NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_department_code\` (\`code\`),
        KEY \`idx_department_parent\` (\`parent_id\`),
        KEY \`idx_department_status\` (\`status\`),
        KEY \`idx_department_leader\` (\`leader_id\`),
        CONSTRAINT \`fk_department_parent\`
          FOREIGN KEY (\`parent_id\`) REFERENCES \`sys_department\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`fk_department_leader\`
          FOREIGN KEY (\`leader_id\`) REFERENCES \`sys_user\` (\`id\`) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await queryRunner.query(`
      ALTER TABLE \`sys_user\`
        ADD CONSTRAINT \`fk_user_primary_department\`
          FOREIGN KEY (\`primary_department_id\`) REFERENCES \`sys_department\` (\`id\`) ON DELETE SET NULL
    `);

    await queryRunner.query(`
      CREATE TABLE \`sys_department_member\` (
        \`id\` varchar(36) NOT NULL,
        \`department_id\` varchar(36) NOT NULL,
        \`user_id\` varchar(36) NOT NULL,
        \`is_manager\` tinyint(1) NOT NULL DEFAULT 0,
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_department_member\` (\`department_id\`, \`user_id\`),
        KEY \`idx_department_member_user\` (\`user_id\`),
        CONSTRAINT \`fk_department_member_department\`
          FOREIGN KEY (\`department_id\`) REFERENCES \`sys_department\` (\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`fk_department_member_user\`
          FOREIGN KEY (\`user_id\`) REFERENCES \`sys_user\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await queryRunner.query(`
      CREATE TABLE \`sys_role\` (
        \`id\` varchar(36) NOT NULL,
        \`code\` varchar(64) NOT NULL,
        \`name\` varchar(100) NOT NULL,
        \`description\` varchar(500) NULL,
        \`status\` varchar(20) NOT NULL DEFAULT 'ACTIVE',
        \`is_system\` tinyint(1) NOT NULL DEFAULT 0,
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_role_code\` (\`code\`),
        KEY \`idx_role_status\` (\`status\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await queryRunner.query(`
      CREATE TABLE \`sys_permission\` (
        \`id\` varchar(36) NOT NULL,
        \`code\` varchar(100) NOT NULL,
        \`name\` varchar(100) NOT NULL,
        \`module\` varchar(50) NOT NULL,
        \`action\` varchar(50) NOT NULL,
        \`description\` varchar(500) NULL,
        \`status\` varchar(20) NOT NULL DEFAULT 'ACTIVE',
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_permission_code\` (\`code\`),
        KEY \`idx_permission_module\` (\`module\`),
        KEY \`idx_permission_status\` (\`status\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await queryRunner.query(`
      CREATE TABLE \`sys_user_role\` (
        \`user_id\` varchar(36) NOT NULL,
        \`role_id\` varchar(36) NOT NULL,
        \`assigned_by\` varchar(36) NULL,
        \`assigned_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`user_id\`, \`role_id\`),
        KEY \`idx_user_role_role\` (\`role_id\`),
        KEY \`idx_user_role_assigner\` (\`assigned_by\`),
        CONSTRAINT \`fk_user_role_user\`
          FOREIGN KEY (\`user_id\`) REFERENCES \`sys_user\` (\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`fk_user_role_role\`
          FOREIGN KEY (\`role_id\`) REFERENCES \`sys_role\` (\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`fk_user_role_assigner\`
          FOREIGN KEY (\`assigned_by\`) REFERENCES \`sys_user\` (\`id\`) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await queryRunner.query(`
      CREATE TABLE \`sys_role_permission\` (
        \`role_id\` varchar(36) NOT NULL,
        \`permission_id\` varchar(36) NOT NULL,
        \`assigned_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`role_id\`, \`permission_id\`),
        KEY \`idx_role_permission_permission\` (\`permission_id\`),
        CONSTRAINT \`fk_role_permission_role\`
          FOREIGN KEY (\`role_id\`) REFERENCES \`sys_role\` (\`id\`) ON DELETE CASCADE,
        CONSTRAINT \`fk_role_permission_permission\`
          FOREIGN KEY (\`permission_id\`) REFERENCES \`sys_permission\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await queryRunner.query(`
      CREATE TABLE \`sys_role_data_scope\` (
        \`id\` varchar(36) NOT NULL,
        \`role_id\` varchar(36) NOT NULL,
        \`resource_code\` varchar(64) NOT NULL,
        \`action\` varchar(32) NOT NULL,
        \`scope_type\` varchar(20) NOT NULL,
        \`include_descendants\` tinyint(1) NOT NULL DEFAULT 0,
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        \`updated_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_role_data_scope\` (\`role_id\`, \`resource_code\`, \`action\`),
        KEY \`idx_role_data_scope_resource\` (\`resource_code\`, \`action\`),
        CONSTRAINT \`fk_role_data_scope_role\`
          FOREIGN KEY (\`role_id\`) REFERENCES \`sys_role\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await queryRunner.query(`
      CREATE TABLE \`sys_data_share\` (
        \`id\` varchar(36) NOT NULL,
        \`resource_code\` varchar(64) NOT NULL,
        \`resource_id\` varchar(64) NOT NULL,
        \`action\` varchar(32) NOT NULL,
        \`grantee_type\` varchar(20) NOT NULL,
        \`grantee_id\` varchar(36) NOT NULL,
        \`granted_by\` varchar(36) NULL,
        \`expires_at\` datetime(6) NULL,
        \`created_at\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        KEY \`idx_data_share_resource\` (\`resource_code\`, \`resource_id\`, \`action\`),
        KEY \`idx_data_share_grantee\` (\`grantee_type\`, \`grantee_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);

    await queryRunner.query(`
      ALTER TABLE \`sys_operation_log\`
        ADD COLUMN \`result\` varchar(20) NOT NULL DEFAULT 'SUCCESS' AFTER \`resource_id\`,
        ADD COLUMN \`summary\` varchar(500) NULL AFTER \`result\`,
        ADD KEY \`idx_operation_log_result\` (\`result\`)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`sys_operation_log\`
        DROP KEY \`idx_operation_log_result\`,
        DROP COLUMN \`summary\`,
        DROP COLUMN \`result\`
    `);

    await queryRunner.query('DROP TABLE IF EXISTS `sys_data_share`');
    await queryRunner.query('DROP TABLE IF EXISTS `sys_role_data_scope`');
    await queryRunner.query('DROP TABLE IF EXISTS `sys_role_permission`');
    await queryRunner.query('DROP TABLE IF EXISTS `sys_user_role`');
    await queryRunner.query('DROP TABLE IF EXISTS `sys_permission`');
    await queryRunner.query('DROP TABLE IF EXISTS `sys_role`');
    await queryRunner.query('DROP TABLE IF EXISTS `sys_department_member`');

    await queryRunner.query('ALTER TABLE `sys_user` DROP FOREIGN KEY `fk_user_primary_department`');
    await queryRunner.query('DROP TABLE IF EXISTS `sys_department`');

    await queryRunner.query(`
      ALTER TABLE \`sys_user\`
        DROP KEY \`idx_sys_user_primary_department\`,
        DROP KEY \`uq_sys_user_username\`,
        DROP COLUMN \`auth_version\`,
        DROP COLUMN \`primary_department_id\`,
        DROP COLUMN \`phone\`,
        DROP COLUMN \`username\`,
        MODIFY COLUMN \`status\` varchar(20) NOT NULL DEFAULT 'active'
    `);
    await queryRunner.query(
      "UPDATE `sys_user` SET `status` = LOWER(`status`) WHERE `status` IN ('ACTIVE', 'DISABLED', 'LOCKED')",
    );
  }
}
