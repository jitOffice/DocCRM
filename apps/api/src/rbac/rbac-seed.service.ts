import { ADMIN_READ_RESOURCES } from './admin-read-policy';
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { PermissionEntity } from '../database/entities/permission.entity';
import { RoleDataScopeEntity } from '../database/entities/role-data-scope.entity';
import { RolePermissionEntity } from '../database/entities/role-permission.entity';
import { RoleEntity } from '../database/entities/role.entity';
import { UserRoleEntity } from '../database/entities/user-role.entity';
import { UserEntity } from '../database/entities/user.entity';
import {
  PERMISSION_SEEDS,
  REGISTRATION_ADMIN_PERMISSIONS,
  RESET_PASSWORD_PERMISSION,
  ROLE_DATA_SCOPE_SEEDS,
  ROLE_PERMISSION_SEEDS,
  ROLE_SEEDS,
  SYSTEM_ADMIN_ROLE,
} from './rbac.constants';
import { syncSystemAdminPermissions } from './system-admin-sync';

export interface RbacSeedSummary {
  permissionsCreated: number;
  rolesCreated: number;
  rolePermissionsCreated: number;
  roleDataScopesCreated: number;
  adminEmail: string | null;
  adminLinked: boolean;
}

@Injectable()
export class RbacSeedService implements OnApplicationBootstrap {
  constructor(private readonly dataSource: DataSource) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.syncRegistrationAdminPermissions();
    await this.syncPasswordResetPermission();
    await this.syncSystemAdminPermissions();
  }

  async syncSystemAdminPermissions(): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await syncSystemAdminPermissions(manager);
    });
  }

  async syncPasswordResetPermission(): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const seed = PERMISSION_SEEDS.find((item) => item.code === RESET_PASSWORD_PERMISSION)!;
      const permissions = manager.getRepository(PermissionEntity);
      await permissions.upsert({ ...seed, status: 'ACTIVE' }, ['code']);
      const permission = await permissions.findOneByOrFail({ code: seed.code });
      const role = await manager.getRepository(RoleEntity).findOneBy({ code: SYSTEM_ADMIN_ROLE });
      if (!role) return;
      await manager
        .getRepository(RolePermissionEntity)
        .createQueryBuilder()
        .insert()
        .values({ roleId: role.id, permissionId: permission.id })
        .orIgnore()
        .execute();
    });
  }

  // Reconcile existing installations without creating roles or granting business roles.
  async syncRegistrationAdminPermissions(): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const role = await manager
        .getRepository(RoleEntity)
        .findOne({ where: { code: SYSTEM_ADMIN_ROLE } });
      if (!role) return;
      for (const code of REGISTRATION_ADMIN_PERMISSIONS) {
        const seed = PERMISSION_SEEDS.find((item) => item.code === code)!;
        const permissions = manager.getRepository(PermissionEntity);
        await permissions.upsert({ ...seed, status: 'ACTIVE' }, ['code']);
        const permission = await permissions.findOneByOrFail({ code });
        await manager
          .getRepository(RolePermissionEntity)
          .createQueryBuilder()
          .insert()
          .values({ roleId: role.id, permissionId: permission.id })
          .orIgnore()
          .execute();
      }
    });
  }

  async seedDefaults(adminEmail?: string | null): Promise<RbacSeedSummary> {
    return this.dataSource.transaction(async (manager) => {
      const summary: RbacSeedSummary = {
        permissionsCreated: 0,
        rolesCreated: 0,
        rolePermissionsCreated: 0,
        roleDataScopesCreated: 0,
        adminEmail: adminEmail ?? null,
        adminLinked: false,
      };

      const permissions = await this.seedPermissions(manager, summary);
      const roles = await this.seedRoles(manager, summary);
      await this.seedRolePermissions(manager, roles, permissions, summary);
      // Reconcile only the forbidden default-role reassign grant; never reset custom roles/scopes.
      await manager.query(
        "DELETE rp FROM sys_role_permission rp JOIN sys_role r ON r.id=rp.role_id JOIN sys_permission p ON p.id=rp.permission_id WHERE r.code IN ('SALES','DELIVERY') AND p.code='ops:delivery:reassign'",
      );
      await manager.query(
        "DELETE ds FROM sys_role_data_scope ds JOIN sys_role r ON r.id=ds.role_id WHERE r.code IN ('SALES','DELIVERY') AND ds.resource_code='delivery' AND ds.action='reassign' AND ds.scope_type='SELF' AND ds.include_descendants=0",
      );
      await this.seedRoleDataScopes(manager, roles, summary);
      await syncSystemAdminPermissions(manager);

      if (adminEmail) {
        summary.adminLinked = await this.assignSystemAdmin(manager, adminEmail, roles);
      }

      return summary;
    });
  }

  private async seedPermissions(
    manager: EntityManager,
    summary: RbacSeedSummary,
  ): Promise<Map<string, PermissionEntity>> {
    const repository = manager.getRepository(PermissionEntity);
    const result = new Map<string, PermissionEntity>();

    for (const seed of PERMISSION_SEEDS) {
      let permission = await repository.findOne({ where: { code: seed.code } });

      if (!permission) {
        permission = repository.create({
          code: seed.code,
          name: seed.name,
          module: seed.module,
          action: seed.action,
          description: seed.description,
          status: 'ACTIVE',
        });
        permission = await repository.save(permission);
        summary.permissionsCreated += 1;
      } else if (
        !Object.values(ADMIN_READ_RESOURCES).includes(seed.code) &&
        (permission.name !== seed.name ||
          permission.module !== seed.module ||
          permission.action !== seed.action ||
          permission.description !== seed.description)
      ) {
        permission.name = seed.name;
        permission.module = seed.module;
        permission.action = seed.action;
        permission.description = seed.description;
        permission = await repository.save(permission);
      }

      result.set(permission.code, permission);
    }

    return result;
  }

  private async seedRoles(
    manager: EntityManager,
    summary: RbacSeedSummary,
  ): Promise<Map<string, RoleEntity>> {
    const repository = manager.getRepository(RoleEntity);
    const result = new Map<string, RoleEntity>();

    for (const seed of ROLE_SEEDS) {
      let role = await repository.findOne({ where: { code: seed.code } });

      if (!role) {
        role = repository.create({
          code: seed.code,
          name: seed.name,
          description: seed.description,
          status: 'ACTIVE',
          isSystem: seed.isSystem,
        });
        role = await repository.save(role);
        summary.rolesCreated += 1;
      } else if (role.isSystem !== seed.isSystem) {
        role.isSystem = seed.isSystem;
        role = await repository.save(role);
      }

      result.set(role.code, role);
    }

    return result;
  }

  private async seedRolePermissions(
    manager: EntityManager,
    roles: Map<string, RoleEntity>,
    permissions: Map<string, PermissionEntity>,
    summary: RbacSeedSummary,
  ): Promise<void> {
    const repository = manager.getRepository(RolePermissionEntity);

    for (const [roleCode, permissionCodes] of Object.entries(ROLE_PERMISSION_SEEDS)) {
      const role = roles.get(roleCode);

      if (!role) {
        continue;
      }

      for (const permissionCode of new Set(permissionCodes)) {
        const permission = permissions.get(permissionCode);

        if (!permission) {
          continue;
        }

        const existing = await repository.findOne({
          where: { roleId: role.id, permissionId: permission.id },
        });

        if (!existing) {
          await repository.insert({ roleId: role.id, permissionId: permission.id });
          summary.rolePermissionsCreated += 1;
        }
      }
    }
  }

  private async seedRoleDataScopes(
    manager: EntityManager,
    roles: Map<string, RoleEntity>,
    summary: RbacSeedSummary,
  ): Promise<void> {
    const repository = manager.getRepository(RoleDataScopeEntity);

    for (const [roleCode, scopes] of Object.entries(ROLE_DATA_SCOPE_SEEDS)) {
      const role = roles.get(roleCode);

      if (!role || scopes.length === 0) {
        continue;
      }

      const existingCount = await repository.count({ where: { roleId: role.id } });

      if (existingCount > 0) {
        continue;
      }

      for (const scope of scopes) {
        await repository.insert({
          roleId: role.id,
          resourceCode: scope.resourceCode,
          action: scope.action,
          scopeType: scope.scopeType,
          includeDescendants: scope.includeDescendants,
        });
        summary.roleDataScopesCreated += 1;
      }
    }
  }

  private async assignSystemAdmin(
    manager: EntityManager,
    adminEmail: string,
    roles: Map<string, RoleEntity>,
  ): Promise<boolean> {
    const user = await manager.getRepository(UserEntity).findOne({
      where: { email: adminEmail.trim().toLowerCase() },
    });
    const role = roles.get(SYSTEM_ADMIN_ROLE);

    if (!user || !role) {
      return false;
    }

    const repository = manager.getRepository(UserRoleEntity);
    const existing = await repository.findOne({
      where: { userId: user.id, roleId: role.id },
    });

    if (!existing) {
      await repository.insert({
        userId: user.id,
        roleId: role.id,
        assignedBy: null,
      });
    }

    return true;
  }
}
