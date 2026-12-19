import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { DataScopeType, EffectiveDataScope } from '@doccrm/shared';
import { Brackets, IsNull, Repository } from 'typeorm';
import { DataShareEntity } from '../database/entities/data-share.entity';
import { DepartmentMemberEntity } from '../database/entities/department-member.entity';
import { DepartmentEntity } from '../database/entities/department.entity';
import { RoleDataScopeEntity } from '../database/entities/role-data-scope.entity';
import { RoleEntity } from '../database/entities/role.entity';
import { UserRoleEntity } from '../database/entities/user-role.entity';
import { UserEntity } from '../database/entities/user.entity';
import { PermissionEntity } from '../database/entities/permission.entity';
import { ADMIN_READ_RESOURCES } from './admin-read-policy';
import { SYSTEM_ADMIN_DATA_SCOPE_SEEDS } from './data-scope-policy';
import { DATA_SCOPE_RANK } from './rbac.constants';
import { DepartmentHierarchyService } from './department-hierarchy.service';

export interface DataScopeTarget {
  ownerUserId?: string | null;
  departmentId?: string | null;
  teamIds?: string[];
  resourceId?: string | null;
}

export interface QueryScopeOptions {
  /**
   * Whether a record-level share may widen the role scope for this query.
   * Set to false when the builder alias does not represent a business record
   * (for example approval instances or user pickers) so shares are never matched
   * against an unrelated id.
   */
  recordShare?: boolean;
}

interface ScopeContext {
  userId: string;
  primaryDepartmentId: string | null;
  departmentSubtree: Set<string>;
  teamIds: Set<string>;
  memberDepartmentIds: Set<string>;
}

interface PolicyEvaluation {
  policy: RoleDataScopeEntity;
  allowed: boolean;
}

@Injectable()
export class DataScopeService {
  constructor(
    @InjectRepository(RoleDataScopeEntity)
    private readonly scopeRepository: Repository<RoleDataScopeEntity>,
    @InjectRepository(UserRoleEntity)
    private readonly userRoleRepository: Repository<UserRoleEntity>,
    @InjectRepository(DepartmentMemberEntity)
    private readonly memberRepository: Repository<DepartmentMemberEntity>,
    @InjectRepository(DepartmentEntity)
    private readonly departmentRepository: Repository<DepartmentEntity>,
    @InjectRepository(DataShareEntity)
    private readonly shareRepository: Repository<DataShareEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(PermissionEntity)
    private readonly permissionRepository: Repository<PermissionEntity>,
    private readonly hierarchy: DepartmentHierarchyService,
  ) {}

  async hasSystemAdminRole(userId: string): Promise<boolean> {
    return this.userRoleRepository
      .createQueryBuilder('ur')
      .innerJoin(RoleEntity, 'r', 'r.id = ur.roleId')
      .where('ur.userId = :userId', { userId })
      .andWhere("r.code = 'SYS_ADMIN' AND r.status = 'ACTIVE'")
      .getExists();
  }

  private adminAllPolicy(resourceCode: string, action: string): RoleDataScopeEntity {
    const policy = new RoleDataScopeEntity();
    policy.resourceCode = resourceCode;
    policy.action = action;
    policy.scopeType = 'ALL';
    policy.includeDescendants = false;
    return policy;
  }

  async hasAdminAllRead(userId: string, resourceCode: string): Promise<boolean> {
    if (!(await this.hasSystemAdminRole(userId))) return false;
    const permissionCode = ADMIN_READ_RESOURCES[resourceCode];
    if (!permissionCode) return false;
    return Boolean(
      await this.permissionRepository.findOne({
        where: { code: permissionCode, status: 'ACTIVE' },
        select: { id: true },
      }),
    );
  }

  private async selectPolicies(
    userId: string,
    resourceCode: string,
    action: string,
    known?: RoleDataScopeEntity[],
  ) {
    if (await this.hasSystemAdminRole(userId)) {
      return [this.adminAllPolicy(resourceCode, action)];
    }

    const policies = known ?? (await this.getUserPolicies(userId));
    const relevant = policies.filter((p) => p.resourceCode === resourceCode && p.action === action);
    return relevant.filter((p) => p.role.code !== 'SYS_ADMIN');
  }

  private async getAdminDataScopeSeeds(): Promise<
    Array<{ resourceCode: string; action: string }>
  > {
    const desired = new Map<string, { resourceCode: string; action: string }>();
    for (const scope of SYSTEM_ADMIN_DATA_SCOPE_SEEDS) {
      desired.set(`${scope.resourceCode}:${scope.action}`, scope);
    }
    const discovered = await this.scopeRepository
      .createQueryBuilder('scope')
      .select('scope.resourceCode', 'resourceCode')
      .addSelect('scope.action', 'action')
      .distinct(true)
      .getRawMany<{ resourceCode: string; action: string }>();
    for (const scope of discovered) {
      desired.set(`${scope.resourceCode}:${scope.action}`, scope);
    }
    return [...desired.values()];
  }

  async getEffectiveScopes(userId: string): Promise<EffectiveDataScope[]> {
    if (await this.hasSystemAdminRole(userId)) {
      const scopes = await this.getAdminDataScopeSeeds();
      return scopes
        .map((scope) => ({
          resourceCode: scope.resourceCode,
          action: scope.action,
          scopeType: 'ALL' as const,
          includeDescendants: false,
        }))
        .sort((left, right) =>
          `${left.resourceCode}:${left.action}`.localeCompare(
            `${right.resourceCode}:${right.action}`,
          ),
        );
    }

    const policies = await this.getUserPolicies(userId);
    const grouped = new Map<string, RoleDataScopeEntity[]>();

    for (const policy of policies) {
      const key = `${policy.resourceCode}:${policy.action}`;
      const group = grouped.get(key) ?? [];
      group.push(policy);
      grouped.set(key, group);
    }

    const effective: EffectiveDataScope[] = [];
    for (const group of grouped.values()) {
      const selected = await this.selectPolicies(
        userId,
        group[0].resourceCode,
        group[0].action,
        group,
      );
      if (selected.length) effective.push(this.toEffectiveScope(selected));
    }
    return effective.sort((left, right) =>
      `${left.resourceCode}:${left.action}`.localeCompare(`${right.resourceCode}:${right.action}`),
    );
  }

  async getEffectiveScope(
    userId: string,
    resourceCode: string,
    action: string,
  ): Promise<EffectiveDataScope | null> {
    const policies = await this.selectPolicies(userId, resourceCode, action);

    if (policies.length === 0) {
      return null;
    }

    return this.toEffectiveScope(policies);
  }

  async canAccess(
    userId: string,
    resourceCode: string,
    action: string,
    target: DataScopeTarget,
  ): Promise<boolean> {
    const policies = await this.selectPolicies(userId, resourceCode, action);

    if (policies.length === 0) {
      return false;
    }

    if (policies.every((policy) => policy.scopeType === 'ALL')) return true;
    const context = await this.buildContext(userId);
    const evaluations: PolicyEvaluation[] = [];

    for (const policy of policies) {
      evaluations.push({
        policy,
        allowed: await this.evaluatePolicy(policy, context, target),
      });
    }

    if (evaluations.every((evaluation) => evaluation.allowed)) return true;

    // A share is an additional grant for exactly one record; role scopes stay untouched.
    return this.hasRecordShare(userId, resourceCode, action, target.resourceId, context);
  }

  async assertCanAccess(
    userId: string,
    resourceCode: string,
    action: string,
    target: DataScopeTarget,
  ): Promise<void> {
    const allowed = await this.canAccess(userId, resourceCode, action, target);

    if (!allowed) {
      throw new ForbiddenException('没有访问该业务数据的权限');
    }
  }

  async getAccessibleDepartmentIds(userId: string): Promise<string[]> {
    if (await this.hasSystemAdminRole(userId)) {
      return [...(await this.hierarchy.getActiveDepartmentIds())];
    }
    const context = await this.buildContext(userId);
    return [...context.departmentSubtree];
  }

  async getTeamIds(userId: string): Promise<string[]> {
    const context = await this.buildContext(userId);
    return [...context.teamIds];
  }

  /**
   * Apply every role policy before paging/aggregation. A valid record-level share is an
   * additional grant for that single record and never widens any role policy.
   */
  async applyQueryScope<T extends import('typeorm').ObjectLiteral>(
    userId: string,
    resourceCode: string,
    action: string,
    query: import('typeorm').SelectQueryBuilder<T>,
    options: QueryScopeOptions = {},
  ): Promise<void> {
    const policies = await this.selectPolicies(userId, resourceCode, action);
    if (!policies.length) throw new ForbiddenException('尚未获得该业务的数据授权');
    if (policies.every((policy) => policy.scopeType === 'ALL')) return;
    const context = await this.buildContext(userId);
    const alias = query.alias;
    const params: Record<string, unknown> = {};
    const conditions: string[] = [];

    for (const [index, policy] of policies.entries()) {
      const key = 'scope' + index;
      const ids = key + 'Ids';
      switch (policy.scopeType) {
        case 'ALL':
          break;
        case 'SELF':
          params[key] = userId;
          conditions.push(alias + '.ownerId = :' + key);
          break;
        case 'DEPARTMENT': {
          const allowed = [
            ...(policy.includeDescendants
              ? context.departmentSubtree
              : context.memberDepartmentIds),
          ];
          if (!allowed.length) {
            conditions.push('1=0');
            break;
          }
          params[ids] = allowed;
          conditions.push(alias + '.departmentId IN (:...' + ids + ')');
          break;
        }
        case 'TEAM': {
          const teams = [...context.teamIds];
          if (!teams.length) {
            conditions.push('1=0');
            break;
          }
          params[ids] = teams;
          conditions.push(
            '(' +
              alias +
              '.teamId IN (:...' +
              ids +
              ') OR ' +
              alias +
              '.departmentId IN (:...' +
              ids +
              ') OR EXISTS (SELECT 1 FROM sys_department_member sm WHERE sm.user_id = ' +
              alias +
              '.owner_id AND sm.department_id IN (:...' +
              ids +
              ')) OR EXISTS (SELECT 1 FROM sys_department sd WHERE sd.leader_id = ' +
              alias +
              '.owner_id AND sd.id IN (:...' +
              ids +
              ')))',
          );
          break;
        }
        case 'SHARED': {
          conditions.push(
            this.shareCondition(
              alias + '.id',
              key + 'Shared',
              resourceCode,
              action,
              userId,
              [...context.memberDepartmentIds],
              params,
            ) ?? '1=0',
          );
          break;
        }
        default:
          conditions.push('1=0');
      }
    }

    if (!conditions.length) return;
    const roleScope = conditions.map((condition) => '(' + condition + ')').join(' AND ');
    let scoped = roleScope;
    if (options.recordShare !== false) {
      const shared = this.shareCondition(
        alias + '.id',
        'scopeShared',
        resourceCode,
        action,
        userId,
        [...context.memberDepartmentIds],
        params,
      );
      if (shared) scoped = '(' + roleScope + ') OR (' + shared + ')';
    }
    // TypeORM does not isolate andWhere() strings, so the whole predicate is wrapped.
    query.andWhere('(' + scoped + ')', params);
  }

  /**
   * Whether exactly one record is shared with the user (or one of their departments).
   * Read grants are satisfied by read/update shares; update grants require an update
   * share. Other actions (delete, export, share, management) are never granted by a share.
   */
  async hasRecordShare(
    userId: string,
    resourceCode: string,
    action: string,
    resourceId: string | null | undefined,
    context?: ScopeContext,
  ): Promise<boolean> {
    if (!resourceId || (action !== 'read' && action !== 'update')) return false;
    const resolved = context ?? (await this.buildContext(userId));
    const departments = [...resolved.memberDepartmentIds];
    const query = this.shareRepository
      .createQueryBuilder('share')
      .leftJoin(UserEntity, 'grantor', 'grantor.id = share.grantedBy')
      .where('share.resourceCode = :sharedResource', { sharedResource: resourceCode })
      .andWhere('share.resourceId = :sharedResourceId', { sharedResourceId: resourceId })
      .andWhere('(share.expiresAt IS NULL OR share.expiresAt > UTC_TIMESTAMP(6))')
      .andWhere(
        "(share.grantedBy IS NULL OR (grantor.id IS NOT NULL AND grantor.status = 'ACTIVE' AND grantor.deletedAt IS NULL))",
      );
    if (action === 'read')
      query.andWhere('share.action IN (:...sharedReadActions)', {
        sharedReadActions: ['read', 'update'],
      });
    else query.andWhere('share.action = :sharedAction', { sharedAction: action });
    query.andWhere(
      new Brackets((where) => {
        where.where("share.granteeType = 'USER' AND share.granteeId = :sharedUser", {
          sharedUser: userId,
        });
        if (departments.length)
          where.orWhere(
            "share.granteeType = 'DEPARTMENT' AND share.granteeId IN (:...sharedDepartments)",
            { sharedDepartments: departments },
          );
      }),
    );
    return query.getExists();
  }

  /**
   * Builds the SQL predicate for a record-level share without changing the user's
   * module permissions or the normal role data scope. Callers may use it as a
   * narrowly-scoped exception when a shared child record references an inaccessible
   * parent record.
   */
  async getRecordSharePredicate(
    userId: string,
    resourceCode: string,
    action: string,
    idColumn: string,
    prefix: string,
  ): Promise<{ sql: string; params: Record<string, unknown> }> {
    const params: Record<string, unknown> = {};
    const context = await this.buildContext(userId);
    return {
      sql:
        this.shareCondition(
          idColumn,
          prefix,
          resourceCode,
          action,
          userId,
          [...context.memberDepartmentIds],
          params,
        ) ?? '1=0',
      params,
    };
  }

  /**
   * SQL predicate for one valid active share of the record referenced by `idColumn`.
   * Revocation (row deleted) and expiry are evaluated at query time, so both take
   * effect immediately for every read entry point.
   */
  private shareCondition(
    idColumn: string,
    prefix: string,
    resourceCode: string,
    action: string,
    userId: string,
    departmentIds: string[],
    params: Record<string, unknown>,
  ): string | null {
    if (action !== 'read' && action !== 'update') return null;
    const resourceKey = prefix + 'Resource';
    const userKey = prefix + 'User';
    const departmentKey = prefix + 'Departments';
    params[resourceKey] = resourceCode;
    params[userKey] = userId;
    let grantees =
      "(ss.grantee_type = 'USER' AND ss.grantee_id = :" + userKey + ')';
    if (departmentIds.length) {
      params[departmentKey] = departmentIds;
      grantees +=
        " OR (ss.grantee_type = 'DEPARTMENT' AND ss.grantee_id IN (:..." + departmentKey + '))';
    }
    const actionClause =
      action === 'read' ? "ss.action IN ('read', 'update')" : "ss.action = 'update'";
    return (
      'EXISTS (SELECT 1 FROM sys_data_share ss ' +
      'LEFT JOIN sys_user grantor ON grantor.id = ss.granted_by ' +
      'WHERE ss.resource_code = :' +
      resourceKey +
      ' AND ss.resource_id = ' +
      idColumn +
      ' AND ' +
      actionClause +
      ' AND (ss.expires_at IS NULL OR ss.expires_at > UTC_TIMESTAMP(6))' +
      " AND (ss.granted_by IS NULL OR (grantor.id IS NOT NULL AND grantor.status = 'ACTIVE' AND grantor.deleted_at IS NULL))" +
      ' AND (' +
      grantees +
      '))'
    );
  }

  private async getUserPolicies(userId: string): Promise<RoleDataScopeEntity[]> {
    return this.scopeRepository
      .createQueryBuilder('scope')
      .innerJoinAndSelect('scope.role', 'role')
      .innerJoin(UserRoleEntity, 'userRole', 'userRole.roleId = role.id')
      .where('userRole.userId = :userId', { userId })
      .andWhere('role.status = :status', { status: 'ACTIVE' })
      .orderBy('scope.resourceCode', 'ASC')
      .addOrderBy('scope.action', 'ASC')
      .getMany();
  }

  private toEffectiveScope(policies: RoleDataScopeEntity[]): EffectiveDataScope {
    const narrowest = policies.reduce((current, policy) =>
      DATA_SCOPE_RANK[policy.scopeType] < DATA_SCOPE_RANK[current.scopeType] ? policy : current,
    );
    const departmentPolicies = policies.filter((policy) => policy.scopeType === 'DEPARTMENT');

    return {
      resourceCode: narrowest.resourceCode,
      action: narrowest.action,
      scopeType: narrowest.scopeType,
      includeDescendants:
        departmentPolicies.length > 0 &&
        departmentPolicies.every((policy) => policy.includeDescendants),
    };
  }

  private async buildContext(userId: string): Promise<ScopeContext> {
    const user = await this.userRepository.findOne({ where: { id: userId } });
    const activeDepartmentIds = await this.hierarchy.getActiveDepartmentIds();
    const departmentIds = new Set<string>();

    if (user?.primaryDepartmentId && activeDepartmentIds.has(user.primaryDepartmentId)) {
      departmentIds.add(user.primaryDepartmentId);
    }

    const memberships = await this.memberRepository
      .createQueryBuilder('member')
      .innerJoin(DepartmentEntity, 'department', 'department.id = member.departmentId')
      .where('member.userId = :userId', { userId })
      .andWhere('department.deletedAt IS NULL')
      .andWhere('department.status = :status', { status: 'ACTIVE' })
      .getMany();

    for (const membership of memberships) {
      departmentIds.add(membership.departmentId);
    }

    const ledDepartments = await this.departmentRepository.find({
      where: { leaderId: userId, status: 'ACTIVE', deletedAt: IsNull() },
      select: { id: true },
    });

    for (const department of ledDepartments) {
      departmentIds.add(department.id);
    }

    const allDescendants = await this.hierarchy.getDescendantIds([...departmentIds], true);
    const subtree = new Set([...allDescendants].filter((id) => activeDepartmentIds.has(id)));
    const teamIds = await this.resolveTeamIds(userId);
    const memberDepartmentIds = new Set<string>(departmentIds);

    for (const teamId of teamIds) {
      memberDepartmentIds.add(teamId);
    }

    return {
      userId,
      primaryDepartmentId: user?.primaryDepartmentId ?? null,
      departmentSubtree: subtree,
      teamIds,
      memberDepartmentIds,
    };
  }

  private async resolveTeamIds(userId: string): Promise<Set<string>> {
    const teams = await this.memberRepository
      .createQueryBuilder('member')
      .innerJoin(DepartmentEntity, 'department', 'department.id = member.departmentId')
      .where('member.userId = :userId', { userId })
      .andWhere('department.type = :type', { type: 'TEAM' })
      .andWhere('department.status = :status', { status: 'ACTIVE' })
      .andWhere('department.deletedAt IS NULL')
      .select('member.departmentId', 'departmentId')
      .getRawMany<{ departmentId: string }>();

    const ledTeams = await this.departmentRepository.find({
      where: { leaderId: userId, type: 'TEAM', status: 'ACTIVE', deletedAt: IsNull() },
      select: { id: true },
    });

    return new Set([...teams.map((team) => team.departmentId), ...ledTeams.map((team) => team.id)]);
  }

  private async evaluatePolicy(
    policy: RoleDataScopeEntity,
    context: ScopeContext,
    target: DataScopeTarget,
  ): Promise<boolean> {
    switch (policy.scopeType as DataScopeType) {
      case 'ALL':
        return true;
      case 'SELF':
        return Boolean(target.ownerUserId) && target.ownerUserId === context.userId;
      case 'TEAM':
        return this.evaluateTeam(policy, context, target);
      case 'DEPARTMENT':
        return this.evaluateDepartment(policy, context, target);
      case 'SHARED':
        return this.evaluateShared(policy, context, target);
      default:
        return false;
    }
  }

  private async evaluateTeam(
    policy: RoleDataScopeEntity,
    context: ScopeContext,
    target: DataScopeTarget,
  ): Promise<boolean> {
    if (context.teamIds.size === 0) {
      return false;
    }

    const targetTeamIds = new Set<string>(target.teamIds ?? []);

    if (target.ownerUserId) {
      const ownerTeams = await this.resolveTeamIds(target.ownerUserId);

      for (const teamId of ownerTeams) {
        targetTeamIds.add(teamId);
      }
    }

    if (target.departmentId) {
      targetTeamIds.add(target.departmentId);
    }

    if (targetTeamIds.size === 0) {
      return false;
    }

    for (const teamId of targetTeamIds) {
      if (context.teamIds.has(teamId)) {
        return true;
      }
    }

    return false;
  }

  private evaluateDepartment(
    policy: RoleDataScopeEntity,
    context: ScopeContext,
    target: DataScopeTarget,
  ): boolean {
    if (!target.departmentId) {
      return false;
    }

    if (policy.includeDescendants) {
      return context.departmentSubtree.has(target.departmentId);
    }

    return context.memberDepartmentIds.has(target.departmentId);
  }

  private async evaluateShared(
    policy: RoleDataScopeEntity,
    context: ScopeContext,
    target: DataScopeTarget,
  ): Promise<boolean> {
    return this.hasRecordShare(
      context.userId,
      policy.resourceCode,
      policy.action,
      target.resourceId,
      context,
    );
  }
}
