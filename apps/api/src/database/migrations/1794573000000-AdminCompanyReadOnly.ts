import type { MigrationInterface, QueryRunner } from 'typeorm';
const resources = {
  customer: 'crm:customer:read',
  contact: 'crm:contact:read',
  lead: 'crm:lead:read',
  opportunity: 'crm:opportunity:read',
  task: 'crm:task:read',
  activity: 'crm:activity:read',
  quote: 'crm:quote:read',
  contract: 'crm:contract:read',
  payment: 'crm:payment:read',
  delivery: 'ops:delivery:read',
  ticket: 'ops:ticket:read',
};
const allowed = [
  'system:user:read',
  'system:user:create',
  'system:user:update',
  'system:user:disable',
  'system:department:read',
  'system:department:create',
  'system:department:update',
  'system:department:disable',
  'system:role:read',
  'system:role:create',
  'system:role:update',
  'system:role:assign',
  'system:permission:read',
  'system:audit:read',
  'approval:template:read',
  'approval:template:create',
  'approval:template:update',
  'approval:template:publish',
  'approval:template:disable',
  'ai:provider:read',
  'ai:provider:manage',
  'ai:provider:test',
  'ai:logs:read',
  'graph:read',
  'graph:manage',
  'crm:customer:read',
  'crm:contact:read',
  'crm:lead:read',
  'crm:opportunity:read',
  'crm:task:read',
  'crm:activity:read',
  'crm:quote:read',
  'crm:contract:read',
  'crm:payment:read',
  'ops:delivery:read',
  'ops:ticket:read',
  'bi:overview:read',
];
export class AdminCompanyReadOnly1794573000000 implements MigrationInterface {
  name = 'AdminCompanyReadOnly1794573000000';
  async up(r: QueryRunner): Promise<void> {
    await r.query(
      'CREATE TABLE IF NOT EXISTS admin_company_read_backup (role_id varchar(36) PRIMARY KEY, payload json NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
    );
    const roles = await r.query("SELECT id FROM sys_role WHERE code='SYS_ADMIN'");
    for (const role of roles) {
      const grants = await r.query('SELECT * FROM sys_role_permission WHERE role_id=?', [role.id]);
      const scopes = await r.query('SELECT * FROM sys_role_data_scope WHERE role_id=?', [role.id]);
      await r.query('INSERT IGNORE INTO admin_company_read_backup(role_id,payload) VALUES (?,?)', [
        role.id,
        JSON.stringify({ grants, scopes }),
      ]);
      for (const code of Object.values(resources)) {
        await r.query(
          "INSERT IGNORE INTO sys_permission(id,code,name,module,action,description,status) VALUES(UUID(),?,?,?,'read','读取授权业务数据','ACTIVE')",
          [code, '查看' + code.split(':')[1], code.startsWith('ops:') ? 'operations' : 'crm'],
        );
      }
      await r.query(
        'DELETE rp FROM sys_role_permission rp JOIN sys_permission p ON p.id=rp.permission_id WHERE rp.role_id=? AND p.code NOT IN (?)',
        [role.id, allowed],
      );
      await r.query(
        'INSERT IGNORE INTO sys_role_permission(role_id,permission_id) SELECT ?,id FROM sys_permission WHERE code IN (?)',
        [role.id, allowed],
      );
      await r.query(
        "DELETE FROM sys_role_data_scope WHERE role_id=? AND (action<>'read' OR resource_code NOT IN (?))",
        [role.id, Object.keys(resources)],
      );
      for (const resource of Object.keys(resources)) {
        await r.query(
          "INSERT INTO sys_role_data_scope(id,role_id,resource_code,action,scope_type,include_descendants) VALUES(UUID(),?,?,'read','ALL',0) ON DUPLICATE KEY UPDATE scope_type='ALL',include_descendants=0",
          [role.id, resource],
        );
      }
    }
  }
  async down(r: QueryRunner): Promise<void> {
    if (!(await r.hasTable('admin_company_read_backup'))) return;
    for (const row of await r.query('SELECT * FROM admin_company_read_backup')) {
      if (
        !(await r.query("SELECT id FROM sys_role WHERE id=? AND code='SYS_ADMIN'", [row.role_id]))
          .length
      )
        continue;
      const snapshot = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
      await r.query('DELETE FROM sys_role_permission WHERE role_id=?', [row.role_id]);
      await r.query('DELETE FROM sys_role_data_scope WHERE role_id=?', [row.role_id]);
      for (const p of snapshot.grants)
        await r.query(
          'INSERT IGNORE INTO sys_role_permission(role_id,permission_id,assigned_at) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM sys_permission WHERE id=?)',
          [p.role_id, p.permission_id, new Date(p.assigned_at), p.permission_id],
        );
      for (const s of snapshot.scopes)
        await r.query(
          'INSERT INTO sys_role_data_scope(id,role_id,resource_code,action,scope_type,include_descendants,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)',
          [
            s.id,
            s.role_id,
            s.resource_code,
            s.action,
            s.scope_type,
            s.include_descendants,
            new Date(s.created_at),
            new Date(s.updated_at),
          ],
        );
    }
    // Shared permission dictionary entries are deliberately retained.
    await r.query('DROP TABLE admin_company_read_backup');
  }
}
