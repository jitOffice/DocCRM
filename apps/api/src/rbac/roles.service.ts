import { notifyRoleMembers } from '../notifications/writer';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type {
  PaginatedData,
  PermissionItem,
  RoleDataScopeItem,
  RoleDetail,
  RoleListItem,
  RolePermissionsData,
  UserSummary,
} from '@doccrm/shared';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { AuditService } from '../logging/audit.service';
import { PermissionEntity } from '../database/entities/permission.entity';
import { RoleDataScopeEntity } from '../database/entities/role-data-scope.entity';
import { RolePermissionEntity } from '../database/entities/role-permission.entity';
import { RoleEntity } from '../database/entities/role.entity';
import { UserRoleEntity } from '../database/entities/user-role.entity';
import { UserEntity } from '../database/entities/user.entity';
import { AdminUsersService } from './admin-users.service';
import { type ActorContext } from './actor-context';
import {
  type CreateRoleDto,
  type RoleListQueryDto,
  type SetRoleDataScopesDto,
  type SetRolePermissionsDto,
  type UpdateRoleDto,
} from './dto/roles.dto';
import { PermissionService } from './permission.service';
import { SYSTEM_ADMIN_DATA_SCOPE_SEEDS } from './data-scope-policy';
import { SYSTEM_ADMIN_ROLE } from './rbac.constants';
import { JitwordSessionService } from '../jitword/jitword-session.service';

@Injectable()
export class RolesService {
  constructor(
    @InjectRepository(RoleEntity)
    private readonly roleRepository: Repository<RoleEntity>,
    @InjectRepository(RolePermissionEntity)
    private readonly rolePermissionRepository: Repository<RolePermissionEntity>,
    @InjectRepository(PermissionEntity)
    private readonly permissionRepository: Repository<PermissionEntity>,
    @InjectRepository(RoleDataScopeEntity)
    private readonly dataScopeRepository: Repository<RoleDataScopeEntity>,
    @InjectRepository(UserRoleEntity)
    private readonly userRoleRepository: Repository<UserRoleEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    private readonly dataSource: DataSource,
    private readonly permissionService: PermissionService,
    private readonly adminUsersService: AdminUsersService,
    private readonly auditService: AuditService,
    private readonly jitwordSessions: JitwordSessionService,
  ) {}

  async list(query: RoleListQueryDto): Promise<PaginatedData<RoleListItem>> {
    const queryBuilder = this.roleRepository.createQueryBuilder('role');

    if (query.q) {
      queryBuilder.andWhere('(role.code LIKE :keyword OR role.name LIKE :keyword)', {
        keyword: `%${query.q.trim()}%`,
      });
    }

    if (query.status) {
      queryBuilder.andWhere('role.status = :status', { status: query.status });
    }

    const [roles, total] = await queryBuilder
      .orderBy('role.isSystem', 'DESC')
      .addOrderBy('role.code', 'ASC')
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize)
      .getManyAndCount();
    const items = await this.toRoleListItems(roles);

    return {
      items,
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.ceil(total / query.pageSize),
    };
  }

  async getById(id: string): Promise<RoleDetail> {
    const role = await this.getEntity(id);
    const [items, permissions, dataScopes] = await Promise.all([
      this.toRoleListItems([role]),
      this.getPermissionItemsForRole(role),
      this.getDataScopeItemsForRole(role),
    ]);

    return {
      ...items[0],
      permissionCount: permissions.length,
      dataScopeCount: dataScopes.length,
      permissions,
      dataScopes,
    };
  }

  async create(dto: CreateRoleDto, actor: ActorContext): Promise<RoleDetail> {
    const code = dto.code.trim().toUpperCase();
    if (code === SYSTEM_ADMIN_ROLE) {
      throw new BadRequestException('系统管理员是系统内置角色，不能重复创建');
    }
    const existing = await this.roleRepository.findOne({ where: { code } });

    if (existing) {
      throw new ConflictException('角色编码已被使用');
    }

    const role = this.roleRepository.create({
      code,
      name: dto.name.trim(),
      description: dto.description?.trim() || null,
      status: 'ACTIVE',
      isSystem: false,
    });
    const saved = await this.roleRepository.save(role);

    await this.auditService.record({
      action: 'system.role.created',
      userId: actor.actorId,
      resourceType: 'role',
      resourceId: saved.id,
      ip: actor.ip,
      userAgent: actor.userAgent,
      summary: `创建角色 ${saved.code}（${saved.name}）`,
      metadata: { code: saved.code, name: saved.name },
    });

    return this.getById(saved.id);
  }

  async update(id: string, dto: UpdateRoleDto, actor: ActorContext): Promise<RoleDetail> {
    const role = await this.getEntity(id);
    const changes: Record<string, unknown> = {};

    if (dto.status === 'DISABLED' && role.isSystem) {
      throw new BadRequestException('系统内置角色不能停用');
    }

    if (dto.name !== undefined && dto.name !== role.name) {
      changes.name = dto.name;
      role.name = dto.name.trim();
    }

    if (dto.description !== undefined) {
      const description = dto.description?.trim() || null;

      if (description !== role.description) {
        changes.description = description;
        role.description = description;
      }
    }

    if (dto.status !== undefined && dto.status !== role.status) {
      changes.status = dto.status;
      role.status = dto.status;
    }

    if (Object.keys(changes).length === 0) {
      return this.getById(id);
    }

    await this.roleRepository.save(role);
    if (changes.status === 'DISABLED')
      await this.jitwordSessions.revokeForRole(role.id, 'ROLE_DISABLED');

    await this.auditService.record({
      action: 'system.role.updated',
      userId: actor.actorId,
      resourceType: 'role',
      resourceId: role.id,
      ip: actor.ip,
      userAgent: actor.userAgent,
      summary: `修改角色 ${role.code}（${role.name}）`,
      metadata: { changes },
    });

    return this.getById(id);
  }

  async getPermissions(id: string): Promise<RolePermissionsData> {
    const role = await this.getEntity(id);
    const permissions = await this.getPermissionItemsForRole(role);

    return {
      roleId: role.id,
      permissionCodes: permissions.map((permission) => permission.code),
      permissions,
    };
  }

  async setPermissions(
    id: string,
    dto: SetRolePermissionsDto,
    actor: ActorContext,
  ): Promise<RolePermissionsData> {
    const role = await this.getEntity(id);
    if (role.code === SYSTEM_ADMIN_ROLE) {
      throw new BadRequestException('超级管理员功能权限由系统维护，不能手工缩减或修改');
    }
    const requestedCodes = [...new Set(dto.permissionCodes)];
    if (role.code !== SYSTEM_ADMIN_ROLE && requestedCodes.includes('system:user:reset-password')) {
      throw new BadRequestException('重置用户密码权限仅可分配给系统管理员角色');
    }
    const permissions =
      requestedCodes.length > 0
        ? await this.permissionRepository.find({ where: { code: In(requestedCodes) } })
        : [];

    if (permissions.length !== requestedCodes.length) {
      throw new BadRequestException('包含不存在的权限编码');
    }

    const disabled = permissions.filter((permission) => permission.status !== 'ACTIVE');

    if (disabled.length > 0) {
      throw new BadRequestException(`权限已停用：${disabled.map((item) => item.code).join('、')}`);
    }

    const current = await this.getPermissionsForRole(role.id);
    const currentCodes = new Set(current.map((permission) => permission.code));
    const nextCodes = new Set(permissions.map((permission) => permission.code));
    const added = permissions.filter((permission) => !currentCodes.has(permission.code));
    const removed = current.filter((permission) => !nextCodes.has(permission.code));

    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(RolePermissionEntity).delete({ roleId: role.id });

      if (permissions.length > 0) {
        await manager.getRepository(RolePermissionEntity).insert(
          permissions.map((permission) => ({
            roleId: role.id,
            permissionId: permission.id,
          })),
        );
      }
      await notifyRoleMembers(manager, role.id);
    });

    if (added.length || removed.length)
      await this.jitwordSessions.revokeForRole(role.id, 'ROLE_PERMISSIONS_CHANGED');

    await this.auditService.record({
      action: 'system.role.permissions.updated',
      userId: actor.actorId,
      resourceType: 'role',
      resourceId: role.id,
      ip: actor.ip,
      userAgent: actor.userAgent,
      summary: `调整角色 ${role.code} 的功能权限`,
      metadata: {
        added: added.map((permission) => permission.code),
        removed: removed.map((permission) => permission.code),
        permissionCodes: [...nextCodes],
      },
    });

    return this.getPermissions(role.id);
  }

  async getDataScopes(id: string): Promise<RoleDataScopeItem[]> {
    const role = await this.getEntity(id);
    return this.getDataScopeItemsForRole(role);
  }

  async setDataScopes(
    id: string,
    dto: SetRoleDataScopesDto,
    actor: ActorContext,
  ): Promise<RoleDataScopeItem[]> {
    const role = await this.getEntity(id);
    if (role.code === SYSTEM_ADMIN_ROLE) {
      throw new BadRequestException('超级管理员数据范围固定为全公司 ALL，由系统维护');
    }
    const seen = new Set<string>();

    for (const scope of dto.scopes) {
      const key = `${scope.resourceCode}:${scope.action}`;

      if (seen.has(key)) {
        throw new BadRequestException(`资源 ${scope.resourceCode} 的操作 ${scope.action} 重复配置`);
      }

      seen.add(key);
    }

    const previous = await this.getDataScopes(role.id);

    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(RoleDataScopeEntity).delete({ roleId: role.id });

      if (dto.scopes.length > 0) {
        await manager.getRepository(RoleDataScopeEntity).insert(
          dto.scopes.map((scope) => ({
            roleId: role.id,
            resourceCode: scope.resourceCode,
            action: scope.action,
            scopeType: scope.scopeType,
            includeDescendants: scope.includeDescendants ?? false,
          })),
        );
      }
      await notifyRoleMembers(manager, role.id);
    });

    await this.jitwordSessions.revokeForRole(role.id, 'ROLE_DATA_SCOPE_CHANGED');

    await this.auditService.record({
      action: 'system.role.data_scopes.updated',
      userId: actor.actorId,
      resourceType: 'role',
      resourceId: role.id,
      ip: actor.ip,
      userAgent: actor.userAgent,
      summary: `调整角色 ${role.code} 的数据范围`,
      metadata: {
        previous: previous.map((scope) => ({
          resourceCode: scope.resourceCode,
          action: scope.action,
          scopeType: scope.scopeType,
          includeDescendants: scope.includeDescendants,
        })),
        current: dto.scopes,
      },
    });

    return this.getDataScopes(role.id);
  }

  async getMembers(id: string): Promise<UserSummary[]> {
    const role = await this.getEntity(id);
    const assignments = await this.userRoleRepository.find({
      where: { roleId: role.id },
      select: { userId: true },
    });

    if (assignments.length === 0) {
      return [];
    }

    const users = await this.userRepository.find({
      where: { id: In(assignments.map((assignment) => assignment.userId)), deletedAt: IsNull() },
      relations: { primaryDepartment: true },
      order: { displayName: 'ASC' },
    });

    return this.adminUsersService.toSummaries(users);
  }

  private async getEntity(id: string): Promise<RoleEntity> {
    const role = await this.roleRepository.findOne({ where: { id } });

    if (!role) {
      throw new NotFoundException('角色不存在');
    }

    return role;
  }

  private async getPermissionsForRole(roleId: string): Promise<PermissionItem[]> {
    const permissions = await this.permissionService.getPermissionsForRole(roleId);

    return permissions.map((permission) => this.toPermissionItem(permission));
  }

  private async getPermissionItemsForRole(role: RoleEntity): Promise<PermissionItem[]> {
    if (role.code !== SYSTEM_ADMIN_ROLE) {
      return this.getPermissionsForRole(role.id);
    }
    const permissions = await this.permissionRepository.find({
      where: { status: 'ACTIVE' },
      order: { module: 'ASC', code: 'ASC' },
    });
    return permissions.map((permission) => this.toPermissionItem(permission));
  }

  private async getDataScopeItemsForRole(role: RoleEntity): Promise<RoleDataScopeItem[]> {
    const rows = await this.dataScopeRepository.find({
      where: { roleId: role.id },
      order: { resourceCode: 'ASC', action: 'ASC' },
    });
    if (role.code !== SYSTEM_ADMIN_ROLE) {
      return rows.map((scope) => this.toDataScopeItem(scope));
    }

    const merged = new Map<string, RoleDataScopeItem>();
    const createdAt = role.createdAt.toISOString();
    const updatedAt = role.updatedAt.toISOString();
    for (const scope of SYSTEM_ADMIN_DATA_SCOPE_SEEDS) {
      const key = `${scope.resourceCode}:${scope.action}`;
      merged.set(key, {
        id: `system:${key}`,
        roleId: role.id,
        resourceCode: scope.resourceCode,
        action: scope.action,
        scopeType: 'ALL',
        includeDescendants: false,
        createdAt,
        updatedAt,
      });
    }
    for (const row of rows) {
      merged.set(`${row.resourceCode}:${row.action}`, {
        ...this.toDataScopeItem(row),
        scopeType: 'ALL',
        includeDescendants: false,
      });
    }
    return [...merged.values()].sort((left, right) =>
      `${left.resourceCode}:${left.action}`.localeCompare(`${right.resourceCode}:${right.action}`),
    );
  }

  private async toRoleListItems(roles: RoleEntity[]): Promise<RoleListItem[]> {
    if (roles.length === 0) {
      return [];
    }

    const roleIds = roles.map((role) => role.id);
    const [memberRows, permissionRows, scopeRows] = await Promise.all([
      this.userRoleRepository
        .createQueryBuilder('userRole')
        .select('userRole.roleId', 'roleId')
        .addSelect('COUNT(*)', 'total')
        .where('userRole.roleId IN (:...roleIds)', { roleIds })
        .groupBy('userRole.roleId')
        .getRawMany<{ roleId: string; total: string }>(),
      this.rolePermissionRepository
        .createQueryBuilder('rolePermission')
        .select('rolePermission.roleId', 'roleId')
        .addSelect('COUNT(*)', 'total')
        .where('rolePermission.roleId IN (:...roleIds)', { roleIds })
        .groupBy('rolePermission.roleId')
        .getRawMany<{ roleId: string; total: string }>(),
      this.dataScopeRepository
        .createQueryBuilder('scope')
        .select('scope.roleId', 'roleId')
        .addSelect('COUNT(*)', 'total')
        .where('scope.roleId IN (:...roleIds)', { roleIds })
        .groupBy('scope.roleId')
        .getRawMany<{ roleId: string; total: string }>(),
    ]);
    const memberCounts = new Map(memberRows.map((row) => [row.roleId, Number(row.total)]));
    const permissionCounts = new Map(permissionRows.map((row) => [row.roleId, Number(row.total)]));
    const scopeCounts = new Map(scopeRows.map((row) => [row.roleId, Number(row.total)]));

    return roles.map((role) => ({
      id: role.id,
      code: role.code,
      name: role.name,
      description: role.description,
      status: role.status,
      isSystem: role.isSystem,
      memberCount: memberCounts.get(role.id) ?? 0,
      permissionCount: permissionCounts.get(role.id) ?? 0,
      dataScopeCount: scopeCounts.get(role.id) ?? 0,
      createdAt: role.createdAt.toISOString(),
      updatedAt: role.updatedAt.toISOString(),
    }));
  }

  private toPermissionItem(permission: PermissionEntity): PermissionItem {
    return {
      id: permission.id,
      code: permission.code,
      name: permission.name,
      module: permission.module,
      action: permission.action,
      description: permission.description,
      status: permission.status,
    };
  }

  private toDataScopeItem(scope: RoleDataScopeEntity): RoleDataScopeItem {
    return {
      id: scope.id,
      roleId: scope.roleId,
      resourceCode: scope.resourceCode,
      action: scope.action,
      scopeType: scope.scopeType,
      includeDescendants: scope.includeDescendants,
      createdAt: scope.createdAt.toISOString(),
      updatedAt: scope.updatedAt.toISOString(),
    };
  }
}
