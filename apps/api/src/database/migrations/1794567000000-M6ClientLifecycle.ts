import type { MigrationInterface, QueryRunner } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { LIFECYCLE_PERMISSIONS } from '../../crm/lifecycle.permissions';
export class M6ClientLifecycle1794567000000 implements MigrationInterface {
  name = 'M6ClientLifecycle1794567000000';
  async up(r: QueryRunner) {
    for (const table of ['customer', 'lead']) {
      await r.query(
        'ALTER TABLE `' +
          table +
          '` ADD COLUMN is_public_pool tinyint(1) NOT NULL DEFAULT 0, ADD COLUMN pool_released_at datetime(6) NULL, ADD COLUMN pool_reason varchar(500) NULL, ADD KEY idx_' +
          table +
          '_pool(is_public_pool,pool_released_at,id)',
      );
    }
    for (const [code, name] of Object.entries(LIFECYCLE_PERMISSIONS)) {
      await r.query(
        'INSERT IGNORE INTO sys_permission(id,code,name,module,action,description,status) VALUES(?,?,?,?,?,?,?)',
        [randomUUID(), code, name, 'crm', code.split(':').slice(2).join(':'), name, 'ACTIVE'],
      );
      for (const role of ['SYS_ADMIN', 'SALES', 'SALES_MANAGER'])
        await r.query(
          'INSERT IGNORE INTO sys_role_permission(role_id,permission_id) SELECT r.id,p.id FROM sys_role r JOIN sys_permission p ON p.code=? WHERE r.code=?',
          [code, role],
        );
    }
  }
  async down(r: QueryRunner) {
    for (const code of Object.keys(LIFECYCLE_PERMISSIONS))
      await r.query('DELETE FROM sys_permission WHERE code=?', [code]);
    for (const table of ['customer', 'lead'])
      await r.query(
        'ALTER TABLE `' +
          table +
          '` DROP INDEX idx_' +
          table +
          '_pool, DROP COLUMN pool_reason, DROP COLUMN pool_released_at, DROP COLUMN is_public_pool',
      );
  }
}
