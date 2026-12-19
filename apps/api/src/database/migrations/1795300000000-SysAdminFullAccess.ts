import type { MigrationInterface, QueryRunner } from 'typeorm';

const SYSTEM_ADMIN_ROLE = 'SYS_ADMIN';
const BACKUP_TABLE = 'sys_admin_full_access_backup';

// Frozen at migration time: every business resource/action that is evaluated through
// DataScopeService. System-governance operations have no row-level data scope.
const DATA_SCOPE_RESOURCE_ACTIONS: Record<string, string[]> = {
  customer: ['read', 'create', 'update', 'delete', 'share'],
  contact: ['read', 'create', 'update', 'delete', 'share'],
  lead: ['read', 'create', 'update', 'delete', 'share'],
  opportunity: ['read', 'create', 'update', 'delete', 'share'],
  task: ['read', 'create', 'update', 'delete', 'share'],
  activity: ['read', 'create', 'update', 'delete', 'share'],
  quote: ['read', 'create', 'update', 'delete', 'share'],
  contract: ['read', 'create', 'update', 'delete', 'share'],
  payment: ['read', 'create', 'update', 'record', 'reverse'],
  delivery: ['read', 'create', 'update', 'accept'],
  ticket: ['read', 'create', 'update', 'assign', 'accept', 'close', 'feedback'],
  success: ['read', 'create', 'update', 'execute'],
};

interface ScopePair {
  resourceCode: string;
  action: string;
}

interface ExistingScope {
  scopeType: string;
  includeDescendants: number | string;
}

export class SysAdminFullAccess1795300000000 implements MigrationInterface {
  name = 'SysAdminFullAccess1795300000000';

  async up(r: QueryRunner): Promise<void> {
    await r.query(
      'CREATE TABLE IF NOT EXISTS ' +
        BACKUP_TABLE +
        ' (id varchar(191) PRIMARY KEY, kind varchar(20) NOT NULL, payload json NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
    );

    const roles = (await r.query('SELECT id FROM sys_role WHERE code=?', [
      SYSTEM_ADMIN_ROLE,
    ])) as Array<{ id: string }>;
    for (const role of roles) {
      await r.query(
        'INSERT IGNORE INTO ' +
          BACKUP_TABLE +
          " (id,kind,payload) SELECT CONCAT('grant:',r.id,':',p.id),'GRANT',JSON_OBJECT('roleId',r.id,'permissionId',p.id) FROM sys_role r JOIN sys_permission p ON p.status='ACTIVE' WHERE r.id=? AND NOT EXISTS(SELECT 1 FROM sys_role_permission rp WHERE rp.role_id=r.id AND rp.permission_id=p.id)",
        [role.id],
      );
      await r.query(
        "INSERT IGNORE INTO sys_role_permission(role_id,permission_id) SELECT r.id,p.id FROM sys_role r JOIN sys_permission p ON p.status='ACTIVE' WHERE r.id=?",
        [role.id],
      );

      const desired = new Map<string, ScopePair>();
      for (const [resourceCode, actions] of Object.entries(DATA_SCOPE_RESOURCE_ACTIONS))
        for (const action of actions) desired.set(`${resourceCode}:${action}`, { resourceCode, action });
      const discovered = (await r.query(
        'SELECT DISTINCT resource_code AS resourceCode, action AS action FROM sys_role_data_scope',
      )) as ScopePair[];
      for (const scope of discovered)
        desired.set(`${scope.resourceCode}:${scope.action}`, scope);

      for (const scope of desired.values()) {
        const existing = (await r.query(
          'SELECT scope_type AS scopeType, include_descendants AS includeDescendants FROM sys_role_data_scope WHERE role_id=? AND resource_code=? AND action=?',
          [role.id, scope.resourceCode, scope.action],
        )) as ExistingScope[];
        const backupId = `${role.id}:${scope.resourceCode}:${scope.action}`;
        if (existing.length === 0) {
          await r.query(
            'INSERT IGNORE INTO ' +
              BACKUP_TABLE +
              " (id,kind,payload) VALUES(?,'SCOPE_INSERT',?)",
            [
              'scope-insert:' + backupId,
              JSON.stringify({
                roleId: role.id,
                resourceCode: scope.resourceCode,
                action: scope.action,
              }),
            ],
          );
        } else if (
          existing[0].scopeType !== 'ALL' ||
          Number(existing[0].includeDescendants) !== 0
        ) {
          await r.query(
            'INSERT IGNORE INTO ' +
              BACKUP_TABLE +
              " (id,kind,payload) VALUES(?,'SCOPE_RESTORE',?)",
            [
              'scope-restore:' + backupId,
              JSON.stringify({
                roleId: role.id,
                resourceCode: scope.resourceCode,
                action: scope.action,
                scopeType: existing[0].scopeType,
                includeDescendants: Boolean(Number(existing[0].includeDescendants)),
              }),
            ],
          );
        }
        await r.query(
          "INSERT INTO sys_role_data_scope(id,role_id,resource_code,action,scope_type,include_descendants) VALUES(UUID(),?,?,?,'ALL',0) ON DUPLICATE KEY UPDATE scope_type='ALL',include_descendants=0",
          [role.id, scope.resourceCode, scope.action],
        );
      }
    }
  }

  async down(r: QueryRunner): Promise<void> {
    if (!(await r.hasTable(BACKUP_TABLE))) return;
    const rows = (await r.query(
      'SELECT kind,payload FROM ' + BACKUP_TABLE + ' ORDER BY id',
    )) as Array<{ kind: string; payload: unknown }>;
    for (const row of rows) {
      const payload = (typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload) as {
        roleId: string;
        permissionId?: string;
        resourceCode?: string;
        action?: string;
        scopeType?: string;
        includeDescendants?: boolean;
      };
      if (row.kind === 'GRANT' && payload.permissionId) {
        await r.query(
          'DELETE rp FROM sys_role_permission rp JOIN sys_role r ON r.id=rp.role_id WHERE r.code=? AND rp.role_id=? AND rp.permission_id=?',
          [SYSTEM_ADMIN_ROLE, payload.roleId, payload.permissionId],
        );
      } else if (row.kind === 'SCOPE_INSERT') {
        await r.query(
          "DELETE FROM sys_role_data_scope WHERE role_id=? AND resource_code=? AND action=? AND scope_type='ALL' AND include_descendants=0",
          [payload.roleId, payload.resourceCode, payload.action],
        );
      } else if (row.kind === 'SCOPE_RESTORE') {
        await r.query(
          'UPDATE sys_role_data_scope SET scope_type=?,include_descendants=? WHERE role_id=? AND resource_code=? AND action=?',
          [
            payload.scopeType,
            payload.includeDescendants ? 1 : 0,
            payload.roleId,
            payload.resourceCode,
            payload.action,
          ],
        );
      }
    }
    await r.query('DROP TABLE ' + BACKUP_TABLE);
  }
}
