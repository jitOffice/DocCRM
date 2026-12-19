import type { MigrationInterface, QueryRunner } from 'typeorm';

export class RegistrationDevicesAndPendingUsers1795080000000
  implements MigrationInterface
{
  name = 'RegistrationDevicesAndPendingUsers1795080000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // PENDING accounts are created by self-registration and cannot authenticate
    // until an administrator approves them. Existing account states are unchanged.
    await queryRunner.query(
      "ALTER TABLE `sys_user` MODIFY COLUMN `status` varchar(20) NOT NULL DEFAULT 'ACTIVE'",
    );

    await queryRunner.query(
      "CREATE TABLE `sys_registration_device_use` (" +
        "`id` varchar(36) NOT NULL, " +
        "`fingerprint_hash` char(64) NOT NULL, " +
        "`user_id` varchar(36) NOT NULL, " +
        "`created_at` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), " +
        "PRIMARY KEY (`id`), " +
        "UNIQUE KEY `uq_registration_device_fingerprint` (`fingerprint_hash`), " +
        "UNIQUE KEY `uq_registration_device_user` (`user_id`), " +
        "CONSTRAINT `fk_registration_device_user` " +
        "FOREIGN KEY (`user_id`) REFERENCES `sys_user` (`id`) ON DELETE CASCADE" +
      ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS `sys_registration_device_use`');
    // Keep the VARCHAR status column; reverting its default is unnecessary and
    // avoids rewriting existing account state values.
  }
}
