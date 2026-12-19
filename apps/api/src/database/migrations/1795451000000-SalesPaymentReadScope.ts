import type { MigrationInterface, QueryRunner } from 'typeorm';

const PERMISSION_CODE = 'crm:payment:read';
const ROLE_CODES = ['SALES', 'SALES_MANAGER'];
const BACKUP_TABLE = 'sales_payment_read_backup';

export class SalesPaymentReadScope1795451000000 implements MigrationInterface {
  name = 'SalesPaymentReadScope1795451000000';

  async up(r: QueryRunner) {
    await r.query(
      `CREATE TABLE IF NOT EXISTS \`${BACKUP_TABLE}\` (role_id varchar(36) NOT NULL PRIMARY KEY, permission_added tinyint(1) NOT NULL DEFAULT 0, scope_added tinyint(1) NOT NULL DEFAULT 0, previous_scope_type varchar(20) NULL, previous_include_descendants tinyint(1) NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );
    await r.query(
      `INSERT IGNORE INTO sys_permission(id,code,name,module,action,description,status) VALUES(UUID(),?,'查看回款与应收计划','crm','read','读取授权范围内的应收计划与回款','ACTIVE')`,
      [PERMISSION_CODE],
    );
    for (const code of ROLE_CODES) {
      for (const role of await r.query('SELECT id FROM sys_role WHERE code=?', [code])) {
        const grants = await r.query(
          'SELECT rp.permission_id FROM sys_role_permission rp JOIN sys_permission p ON p.id=rp.permission_id WHERE rp.role_id=? AND p.code=?',
          [role.id, PERMISSION_CODE],
        );
        const scopes = await r.query(
          "SELECT scope_type,include_descendants FROM sys_role_data_scope WHERE role_id=? AND resource_code='payment' AND action='read'",
          [role.id],
        );
        await r.query(
          `INSERT INTO \`${BACKUP_TABLE}\`(role_id,permission_added,scope_added,previous_scope_type,previous_include_descendants) VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE role_id=role_id`,
          [
            role.id,
            grants.length ? 0 : 1,
            scopes.length ? 0 : 1,
            scopes[0]?.scope_type ?? null,
            scopes[0]?.include_descendants ?? null,
          ],
        );
        await r.query(
          'INSERT IGNORE INTO sys_role_permission(role_id,permission_id) SELECT ?,p.id FROM sys_permission p WHERE p.code=?',
          [role.id, PERMISSION_CODE],
        );
        await r.query(
          "INSERT INTO sys_role_data_scope(id,role_id,resource_code,action,scope_type,include_descendants) VALUES(UUID(),?,'payment','read','ALL',0) ON DUPLICATE KEY UPDATE scope_type='ALL',include_descendants=0",
          [role.id],
        );
      }
    }
  }

  async down(r: QueryRunner) {
    if (!(await r.hasTable(BACKUP_TABLE))) return;
    for (const row of await r.query(`SELECT * FROM \`${BACKUP_TABLE}\``)) {
      if (row.permission_added)
        await r.query(
          'DELETE rp FROM sys_role_permission rp JOIN sys_permission p ON p.id=rp.permission_id WHERE rp.role_id=? AND p.code=?',
          [row.role_id, PERMISSION_CODE],
        );
      if (row.scope_added)
        await r.query(
          "DELETE FROM sys_role_data_scope WHERE role_id=? AND resource_code='payment' AND action='read'",
          [row.role_id],
        );
      else if (row.previous_scope_type)
        await r.query(
          "UPDATE sys_role_data_scope SET scope_type=?,include_descendants=? WHERE role_id=? AND resource_code='payment' AND action='read'",
          [row.previous_scope_type, row.previous_include_descendants ? 1 : 0, row.role_id],
        );
    }
    await r.query(`DROP TABLE \`${BACKUP_TABLE}\``);
  }
}
