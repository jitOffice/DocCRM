import type { EntityManager } from 'typeorm';
import { PermissionEntity } from '../database/entities/permission.entity';
import { RoleDataScopeEntity } from '../database/entities/role-data-scope.entity';
import { RolePermissionEntity } from '../database/entities/role-permission.entity';
import { RoleEntity } from '../database/entities/role.entity';
import { SYSTEM_ADMIN_DATA_SCOPE_SEEDS } from './data-scope-policy';
import { SYSTEM_ADMIN_ROLE } from './rbac.constants';

export interface SystemAdminSyncSummary {
  permissionsLinked: number;
  dataScopesSynced: number;
}

// Reconciles the built-in administrator with every active permission and every actual
// row-level business scope. These grants are intentionally derived from the database so
// permissions registered by dedicated CRM/finance/operations seeds are included.
export async function syncSystemAdminPermissions(
  manager: EntityManager,
): Promise<SystemAdminSyncSummary> {
  const role = await manager.getRepository(RoleEntity).findOne({
    where: { code: SYSTEM_ADMIN_ROLE },
  });
  if (!role) {
    return { permissionsLinked: 0, dataScopesSynced: 0 };
  }

  if (!role.isSystem) {
    role.isSystem = true;
    await manager.getRepository(RoleEntity).save(role);
  }

  const permissions = await manager.getRepository(PermissionEntity).find({
    where: { status: 'ACTIVE' },
    select: { id: true },
  });
  const existingAssignments = await manager.getRepository(RolePermissionEntity).find({
    where: { roleId: role.id },
    select: { permissionId: true },
  });
  const assigned = new Set(existingAssignments.map((row) => row.permissionId));
  const missingAssignments = permissions
    .filter((permission) => !assigned.has(permission.id))
    .map((permission) => ({ roleId: role.id, permissionId: permission.id }));

  if (missingAssignments.length) {
    await manager
      .getRepository(RolePermissionEntity)
      .createQueryBuilder()
      .insert()
      .values(missingAssignments)
      .orIgnore()
      .execute();
  }

  const desiredScopes = new Map<string, { resourceCode: string; action: string }>();
  for (const scope of SYSTEM_ADMIN_DATA_SCOPE_SEEDS) {
    desiredScopes.set(`${scope.resourceCode}:${scope.action}`, scope);
  }
  const discoveredScopes = await manager
    .getRepository(RoleDataScopeEntity)
    .createQueryBuilder('scope')
    .select('scope.resourceCode', 'resourceCode')
    .addSelect('scope.action', 'action')
    .distinct(true)
    .getRawMany<{ resourceCode: string; action: string }>();
  for (const scope of discoveredScopes) {
    desiredScopes.set(`${scope.resourceCode}:${scope.action}`, scope);
  }

  if (desiredScopes.size) {
    const values = [...desiredScopes.values()];
    const parameters: string[] = [];
    const placeholders = values.map((scope) => {
      parameters.push(role.id, scope.resourceCode, scope.action);
      return '(UUID(),?,?,?,\'ALL\',0)';
    });
    await manager.query(
      'INSERT INTO sys_role_data_scope(id,role_id,resource_code,action,scope_type,include_descendants) VALUES ' +
        placeholders.join(',') +
        " ON DUPLICATE KEY UPDATE scope_type='ALL',include_descendants=0",
      parameters,
    );
  }

  return {
    permissionsLinked: missingAssignments.length,
    dataScopesSynced: desiredScopes.size,
  };
}
