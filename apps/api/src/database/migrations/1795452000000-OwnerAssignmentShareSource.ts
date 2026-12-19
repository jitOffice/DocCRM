import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tracks why a record-level share exists. Owner transfers create narrow read grants
 * against the linked customer/contact/task records a new owner needs; a later transfer
 * can revoke only those grants without touching manual shares.
 */
export class OwnerAssignmentShareSource1795452000000 implements MigrationInterface {
  name = 'OwnerAssignmentShareSource1795452000000';

  async up(runner: QueryRunner): Promise<void> {
    if (!(await runner.hasColumn('sys_data_share', 'source'))) {
      await runner.query(
        "ALTER TABLE sys_data_share ADD COLUMN source varchar(32) NOT NULL DEFAULT 'MANUAL'",
      );
    }
    if (!(await runner.hasColumn('sys_data_share', 'source_resource_code'))) {
      await runner.query(
        'ALTER TABLE sys_data_share ADD COLUMN source_resource_code varchar(64) NULL',
      );
    }
    if (!(await runner.hasColumn('sys_data_share', 'source_resource_id'))) {
      await runner.query(
        'ALTER TABLE sys_data_share ADD COLUMN source_resource_id varchar(64) NULL',
      );
    }
    const index = (await runner.query(
      "SHOW INDEX FROM sys_data_share WHERE Key_name='idx_data_share_source'",
    )) as unknown[];
    if (!index.length) {
      await runner.query(
        'ALTER TABLE sys_data_share ADD KEY idx_data_share_source (source_resource_code, source_resource_id)',
      );
    }
  }

  async down(runner: QueryRunner): Promise<void> {
    const index = (await runner.query(
      "SHOW INDEX FROM sys_data_share WHERE Key_name='idx_data_share_source'",
    )) as unknown[];
    if (index.length)
      await runner.query('ALTER TABLE sys_data_share DROP INDEX idx_data_share_source');
    if (await runner.hasColumn('sys_data_share', 'source_resource_id')) {
      await runner.query('ALTER TABLE sys_data_share DROP COLUMN source_resource_id');
    }
    if (await runner.hasColumn('sys_data_share', 'source_resource_code')) {
      await runner.query('ALTER TABLE sys_data_share DROP COLUMN source_resource_code');
    }
    if (await runner.hasColumn('sys_data_share', 'source')) {
      await runner.query('ALTER TABLE sys_data_share DROP COLUMN source');
    }
  }
}
