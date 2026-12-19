import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { AuthUser, CurrentUserProfile, DepartmentSummary, RoleSummary } from '@doccrm/shared';
import { In, IsNull, Repository } from 'typeorm';
import { DepartmentMemberEntity } from '../database/entities/department-member.entity';
import { DepartmentEntity } from '../database/entities/department.entity';
import { PermissionEntity } from '../database/entities/permission.entity';
import { RolePermissionEntity } from '../database/entities/role-permission.entity';
import { RoleEntity } from '../database/entities/role.entity';
import { UserRoleEntity } from '../database/entities/user-role.entity';
import { UserEntity } from '../database/entities/user.entity';
import { DataScopeService } from './data-scope.service';
import { OrganizationResolverService } from './organization-resolver.service';
import { SYSTEM_ADMIN_ROLE } from './rbac.constants';

@Injectable()
export class PermissionService {
  constructor(
    @InjectRepository(UserRoleEntity)
    private readonly userRoleRepository: Repository<UserRoleEntity>,
    @InjectRepository(RoleEntity)
    private readonly roleRepository: Repository<RoleEntity>,
    @InjectRepository(RolePermissionEntity)
    private readonly rolePermissionRepository: Repository<RolePermissionEntity>,
    @InjectRepository(PermissionEntity)
    private readonly permissionRepository: Repository<PermissionEntity>,
    @InjectRepository(DepartmentMemberEntity)
    private readonly memberRepository: Repository<DepartmentMemberEntity>,
    @InjectRepository(DepartmentEntity)
    private readonly departmentRepository: Repository<DepartmentEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    private readonly dataScopeService: DataScopeService,
    private readonly organizationResolver: OrganizationResolverService,
  ) {}

  async getPermissionCodes(userId: string): Promise<string[]> {
    if (await this.hasActiveSystemAdminRole(userId)) {
      const permissions = await this.permissionRepository.find({
        where: { status: 'ACTIVE' },
        select: { code: true },
        order: { code: 'ASC' },
      });
      return permissions.map((permission) => permission.code);
    }

    const rows = await this.rolePermissionRepository
      .createQueryBuilder('rolePermission')
      .innerJoin(RoleEntity, 'role', 'role.id = rolePermission.roleId')
      .innerJoin(PermissionEntity, 'permission', 'permission.id = rolePermission.permissionId')
      .innerJoin(UserRoleEntity, 'userRole', 'userRole.roleId = role.id')
      .where('userRole.userId = :userId', { userId })
      .andWhere('role.status = :roleStatus', { roleStatus: 'ACTIVE' })
      .andWhere('permission.status = :permissionStatus', { permissionStatus: 'ACTIVE' })
      .select('permission.code', 'code')
      .distinct(true)
      .orderBy('permission.code', 'ASC')
      .getRawMany<{ code: string }>();

    return rows.map((row) => row.code);
  }

  async hasActiveSystemAdminRole(userId: string): Promise<boolean> {
    return this.userRoleRepository
      .createQueryBuilder('userRole')
      .innerJoin(RoleEntity, 'role', 'role.id = userRole.roleId')
      .where('userRole.userId = :userId', { userId })
      .andWhere('role.code = :roleCode', { roleCode: SYSTEM_ADMIN_ROLE })
      .andWhere('role.status = :roleStatus', { roleStatus: 'ACTIVE' })
      .getExists();
  }

  async hasPermission(userId: string, permissionCode: string): Promise<boolean> {
    const codes = await this.getPermissionCodes(userId);
    return codes.includes(permissionCode);
  }

  async hasAllPermissions(userId: string, permissionCodes: string[]): Promise<boolean> {
    if (permissionCodes.length === 0) {
      return true;
    }

    const codes = new Set(await this.getPermissionCodes(userId));
    return permissionCodes.every((code) => codes.has(code));
  }

  async getRoleSummaries(userId: string): Promise<RoleSummary[]> {
    const roles = await this.getActiveRoles(userId);

    return roles.map((role) => ({
      id: role.id,
      code: role.code,
      name: role.name,
      isSystem: role.isSystem,
    }));
  }

  async getActiveRoles(userId: string): Promise<RoleEntity[]> {
    return this.roleRepository
      .createQueryBuilder('role')
      .innerJoin(UserRoleEntity, 'userRole', 'userRole.roleId = role.id')
      .where('userRole.userId = :userId', { userId })
      .andWhere('role.status = :status', { status: 'ACTIVE' })
      .orderBy('role.code', 'ASC')
      .getMany();
  }

  async getPermissionsForRole(roleId: string): Promise<PermissionEntity[]> {
    return this.permissionRepository
      .createQueryBuilder('permission')
      .innerJoin(
        RolePermissionEntity,
        'rolePermission',
        'rolePermission.permissionId = permission.id',
      )
      .where('rolePermission.roleId = :roleId', { roleId })
      .orderBy('permission.module', 'ASC')
      .addOrderBy('permission.code', 'ASC')
      .getMany();
  }

  async getPermissionsForUser(userId: string): Promise<PermissionEntity[]> {
    if (await this.hasActiveSystemAdminRole(userId)) {
      return this.permissionRepository.find({
        where: { status: 'ACTIVE' },
        order: { module: 'ASC', code: 'ASC' },
      });
    }

    const codes = await this.getPermissionCodes(userId);
    if (!codes.length) return [];
    return this.permissionRepository
      .createQueryBuilder('permission')
      .innerJoin(
        RolePermissionEntity,
        'rolePermission',
        'rolePermission.permissionId = permission.id',
      )
      .innerJoin(RoleEntity, 'role', 'role.id = rolePermission.roleId')
      .innerJoin(UserRoleEntity, 'userRole', 'userRole.roleId = role.id')
      .where('userRole.userId = :userId', { userId })
      .andWhere('role.status = :roleStatus', { roleStatus: 'ACTIVE' })
      .andWhere('permission.status = :permissionStatus', { permissionStatus: 'ACTIVE' })
      .andWhere('permission.code IN (:...codes)', { codes })
      .distinct(true)
      .orderBy('permission.module', 'ASC')
      .addOrderBy('permission.code', 'ASC')
      .getMany();
  }

  async getProfile(userId: string): Promise<CurrentUserProfile | null> {
    const user = await this.userRepository.findOne({
      where: { id: userId, deletedAt: IsNull() },
    });

    if (!user) {
      return null;
    }

    const [roles, permissions, dataScopes, memberships, graph] = await Promise.all([
      this.getRoleSummaries(userId),
      this.getPermissionCodes(userId),
      this.dataScopeService.getEffectiveScopes(userId),
      this.memberRepository.find({
        where: { userId },
        select: { departmentId: true },
      }),
      this.organizationResolver.getGraph(),
    ]);
    const organization = this.organizationResolver.resolve(
      graph,
      user.primaryDepartmentId,
      memberships.map((membership) => membership.departmentId),
    );

    return {
      ...this.toAuthUser(user),
      primaryDepartment: organization.primaryDepartment
        ? this.toDepartmentSummary(organization.primaryDepartment)
        : null,
      teams: organization.teams.map((team) => this.toDepartmentSummary(team)),
      roles,
      permissions,
      dataScopes,
    };
  }

  async getTeams(userId: string): Promise<DepartmentSummary[]> {
    const [user, memberships, graph] = await Promise.all([
      this.userRepository.findOne({
        where: { id: userId, deletedAt: IsNull() },
        select: { id: true, primaryDepartmentId: true },
      }),
      this.memberRepository.find({
        where: { userId },
        select: { departmentId: true },
      }),
      this.organizationResolver.getGraph(),
    ]);
    const organization = this.organizationResolver.resolve(
      graph,
      user?.primaryDepartmentId ?? null,
      memberships.map((membership) => membership.departmentId),
    );

    return organization.teams.map((team) => this.toDepartmentSummary(team));
  }

  async getDepartmentsByIds(ids: string[]): Promise<DepartmentEntity[]> {
    if (ids.length === 0) {
      return [];
    }

    return this.departmentRepository.find({
      where: { id: In(ids), deletedAt: IsNull() },
    });
  }

  toDepartmentSummary(
    department: Pick<
      DepartmentEntity,
      'id' | 'name' | 'code' | 'type' | 'parentId' | 'status'
    >,
  ): DepartmentSummary {
    return {
      id: department.id,
      name: department.name,
      code: department.code,
      type: department.type,
      parentId: department.parentId,
      status: department.status,
    };
  }

  toAuthUser(user: UserEntity): AuthUser {
    return {
      id: user.id,
      username: user.username,
      email: user.email,
      displayName: user.displayName,
      phone: user.phone,
      status: user.status,
      primaryDepartmentId: user.primaryDepartmentId,
      lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
      createdAt: user.createdAt.toISOString(),
    };
  }
}
