import type { MigrationInterface, QueryRunner } from 'typeorm';

export class RegistrationResubmission1795200000000 implements MigrationInterface {
  name = 'RegistrationResubmission1795200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE `sys_user` ' +
        'ADD COLUMN `registration_submitted_at` datetime(6) NULL, ' +
        'ADD COLUMN `registration_attempt` int NOT NULL DEFAULT 0',
    );

    await queryRunner.query(
      "UPDATE `sys_user` SET `registration_submitted_at` = `created_at`, `registration_attempt` = 1 " +
        "WHERE `status` IN ('PENDING', 'REJECTED') AND `registration_attempt` = 0",
    );

    await queryRunner.query(
      'CREATE INDEX `idx_operation_log_resource_created` ' +
        'ON `sys_operation_log` (`resource_id`, `created_at`)',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX `idx_operation_log_resource_created` ON `sys_operation_log`');
    await queryRunner.query(
      'ALTER TABLE `sys_user` ' +
        'DROP COLUMN `registration_attempt`, ' +
        'DROP COLUMN `registration_submitted_at`',
    );
  }
}
