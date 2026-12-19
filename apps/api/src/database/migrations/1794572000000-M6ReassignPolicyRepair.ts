import { MigrationInterface, QueryRunner } from 'typeorm';
export class M6ReassignPolicyRepair1794572000000 implements MigrationInterface {
  name = 'M6ReassignPolicyRepair1794572000000';
  async up(r: QueryRunner) {
    await r.query(
      'CREATE TABLE IF NOT EXISTS m6_reassign_repair_backup (id varchar(100) PRIMARY KEY,kind varchar(16) NOT NULL,payload json NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci',
    );
    await r.query(
      "INSERT IGNORE INTO m6_reassign_repair_backup(id,kind,payload) SELECT CONCAT('grant:',rp.role_id,':',rp.permission_id),'GRANT',JSON_OBJECT('roleId',rp.role_id,'permissionId',rp.permission_id,'assignedAt',rp.assigned_at) FROM sys_role_permission rp JOIN sys_role r ON r.id=rp.role_id JOIN sys_permission p ON p.id=rp.permission_id WHERE r.code IN ('SALES','DELIVERY') AND p.code='ops:delivery:reassign'",
    );
    await r.query(
      "INSERT IGNORE INTO m6_reassign_repair_backup(id,kind,payload) SELECT CONCAT('scope:',ds.id),'SCOPE',JSON_OBJECT('id',ds.id,'roleId',ds.role_id,'resourceCode',ds.resource_code,'action',ds.action,'scopeType',ds.scope_type,'includeDescendants',ds.include_descendants,'createdAt',ds.created_at,'updatedAt',ds.updated_at) FROM sys_role_data_scope ds JOIN sys_role r ON r.id=ds.role_id WHERE r.code IN ('SALES','DELIVERY') AND ds.resource_code='delivery' AND ds.action='reassign' AND ds.scope_type='SELF' AND ds.include_descendants=0",
    );
    await r.query(
      "DELETE rp FROM sys_role_permission rp JOIN sys_role r ON r.id=rp.role_id JOIN sys_permission p ON p.id=rp.permission_id WHERE r.code IN ('SALES','DELIVERY') AND p.code='ops:delivery:reassign'",
    );
    await r.query(
      "DELETE ds FROM sys_role_data_scope ds JOIN sys_role r ON r.id=ds.role_id WHERE r.code IN ('SALES','DELIVERY') AND ds.resource_code='delivery' AND ds.action='reassign' AND ds.scope_type='SELF' AND ds.include_descendants=0",
    );
  }
  async down(r: QueryRunner) {
    if (!(await r.hasTable('m6_reassign_repair_backup'))) return;
    const rows = await r.query('SELECT kind,payload FROM m6_reassign_repair_backup ORDER BY id');
    for (const row of rows) {
      const p = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
      if (row.kind === 'GRANT')
        await r.query(
          'INSERT IGNORE INTO sys_role_permission(role_id,permission_id,assigned_at) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM sys_role WHERE id=?) AND EXISTS(SELECT 1 FROM sys_permission WHERE id=?)',
          [p.roleId, p.permissionId, p.assignedAt, p.roleId, p.permissionId],
        );
      else
        await r.query(
          'INSERT IGNORE INTO sys_role_data_scope(id,role_id,resource_code,action,scope_type,include_descendants,created_at,updated_at) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM sys_role WHERE id=?)',
          [
            p.id,
            p.roleId,
            p.resourceCode,
            p.action,
            p.scopeType,
            p.includeDescendants,
            p.createdAt,
            p.updatedAt,
            p.roleId,
          ],
        );
    }
    await r.query('DROP TABLE m6_reassign_repair_backup');
  }
}
