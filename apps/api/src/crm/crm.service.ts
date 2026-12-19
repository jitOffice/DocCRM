import { notify } from '../notifications/writer';
import { writeGraphEvent } from '../graph/graph-outbox.subscriber';
import type { DuplicateQueryDto, LifecycleQueryDto, PoolActionDto } from './lifecycle.dto';
import { AuditService } from '../logging/audit.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  DataSource,
  EntityManager,
  In,
  IsNull,
  Repository,
  QueryFailedError,
  type SelectQueryBuilder,
} from 'typeorm';
import type { CrmResource } from '@doccrm/shared';
import { DataScopeService } from '../rbac/data-scope.service';
import { PermissionService } from '../rbac/permission.service';
import { TraceContextService } from '../common/utils/trace-context.service';
import { JitwordSessionService } from '../jitword/jitword-session.service';
import { UserEntity } from '../database/entities/user.entity';
import { DepartmentEntity } from '../database/entities/department.entity';
import { OperationLogEntity } from '../database/entities/operation-log.entity';
import { DataShareEntity } from '../database/entities/data-share.entity';
import { OwnedEntity } from './entities/owned.entity';
import { CrmListDto, ConvertLeadDto, ChangeStageDto, ShareCrmDto } from './crm.dto';

import { CRM_ENTITIES } from './entities';
export { CRM_ENTITIES } from './entities';
type Row = OwnedEntity & { name: string; [key: string]: unknown };
const REQUIRED: Record<CrmResource, string[]> = {
  customer: ['name', 'customerType', 'status'],
  contact: ['name', 'customerId', 'isPrimary'],
  lead: ['name', 'companyName', 'contactName', 'estimatedAmount', 'status'],
  opportunity: ['name', 'customerId', 'amount', 'currency', 'riskLevel'],
  task: ['name', 'dueAt', 'priority', 'status'],
  activity: ['name', 'content', 'type', 'occurredAt'],
};
const LINKS: Record<string, CrmResource> = {
  customerId: 'customer',
  leadId: 'lead',
  opportunityId: 'opportunity',
  primaryContactId: 'contact',
  contactId: 'contact',
  taskId: 'task',
};
const STAGES = ['DISCOVERY', 'QUALIFICATION', 'PROPOSAL', 'NEGOTIATION', 'WON'];
const LEAD_TRANSITIONS: Record<string, string[]> = {
  NEW: ['ASSIGNED', 'FOLLOWING', 'INVALID'],
  ASSIGNED: ['FOLLOWING', 'INVALID'],
  FOLLOWING: ['QUALIFIED', 'INVALID'],
  QUALIFIED: ['FOLLOWING', 'INVALID'],
  INVALID: ['NEW'],
  CONVERTED: [],
};
const TASK_TRANSITIONS: Record<string, string[]> = {
  TODO: ['IN_PROGRESS', 'COMPLETED', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: ['TODO'],
};
const CRM_KINDS: ReadonlySet<string> = new Set(Object.keys(CRM_ENTITIES));
const KIND_LABELS: Record<string, string> = {
  customer: '客户',
  contact: '联系人',
  lead: '线索',
  opportunity: '商机',
  task: '任务',
  activity: '跟进记录',
};
const ASSIGN_TITLES: Record<string, string> = {
  customer: '你已被指定为客户负责人',
  contact: '你已被指定为联系人负责人',
  lead: '你有一条新的待跟进线索',
  opportunity: '你有一条新的待跟进商机',
  task: '你有一条新的待办任务',
  activity: '你有一条新的跟进记录',
};
interface LinkedTarget {
  kind: CrmResource;
  row: Row;
}
interface OwnerAuthorization {
  resourceCode: string;
  resourceId: string;
  name: string;
}

@Injectable()
export class CrmService {
  constructor(
    private readonly db: DataSource,
    private readonly scopes: DataScopeService,
    private readonly permissions: PermissionService,
    private readonly trace: TraceContextService,
    private readonly auditLog: AuditService,
    private readonly jitwordSessions: JitwordSessionService,
  ) {}
  private repo(kind: CrmResource, m: EntityManager = this.db.manager): Repository<Row> {
    return m.getRepository(CRM_ENTITIES[kind]) as unknown as Repository<Row>;
  }
  private target(row: OwnedEntity) {
    return {
      ownerUserId: row.ownerId,
      departmentId: row.departmentId,
      teamIds: row.teamId ? [row.teamId] : [],
      resourceId: row.id,
    };
  }
  private async permit(kind: string, action: string, user: string, row?: OwnedEntity) {
    if (!(await this.permissions.hasPermission(user, 'crm:' + kind + ':' + action)))
      throw new ForbiddenException('没有执行此业务操作的权限');
    if (row) {
      try {
        await this.scopes.assertCanAccess(user, kind, action, this.target(row));
      } catch (error) {
        await this.auditLog.record({
          action: 'authz.denied',
          userId: user,
          resourceType: kind,
          resourceId: row.id,
          result: 'FAILURE',
          summary: '业务数据范围拒绝访问',
          metadata: { requestedAction: action },
        });
        throw error;
      }
    }
  }
  private async entity(
    kind: CrmResource,
    id: string,
    user: string,
    action = 'read',
    m: EntityManager = this.db.manager,
    lock = false,
  ): Promise<Row> {
    const row = await this.repo(kind, m).findOne({
      where: { id },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (
      !row ||
      (row.isPublicPool && !(action === 'read' && (await this.scopes.hasAdminAllRead(user, kind))))
    )
      throw new NotFoundException('业务记录不存在');
    await this.permit(kind, action, user, row);
    return row;
  }
  private async owner(
    ownerId: string,
    requestedTeamId: unknown,
    beforeTeamId: string | null,
    ownerChanged: boolean,
    m: EntityManager,
  ) {
    const owner = await m
      .getRepository(UserEntity)
      .findOne({ where: { id: ownerId, status: 'ACTIVE', deletedAt: IsNull() } });
    if (!owner) throw new BadRequestException('负责人不存在或已停用');
    if (owner.primaryDepartmentId) {
      const dep = await m.getRepository(DepartmentEntity).findOne({
        where: { id: owner.primaryDepartmentId, status: 'ACTIVE', deletedAt: IsNull() },
      });
      if (!dep) throw new BadRequestException('负责人部门已停用');
    }
    const teams = await this.scopes.getTeamIds(ownerId);
    let teamId: string | null;
    if (requestedTeamId === undefined) {
      const retained =
        !ownerChanged && typeof beforeTeamId === 'string' && teams.includes(beforeTeamId)
          ? beforeTeamId
          : null;
      teamId = retained ?? (teams.length === 1 ? teams[0] : null);
    } else if (typeof requestedTeamId === 'string' && requestedTeamId) {
      if (!teams.includes(requestedTeamId)) throw new BadRequestException('负责人不属于所选团队');
      teamId = requestedTeamId;
    } else {
      teamId = null;
    }
    return {
      ownerId,
      departmentId: owner.primaryDepartmentId,
      teamId,
    };
  }
  private isCrmKind(kind: string): kind is CrmResource {
    return CRM_KINDS.has(kind);
  }
  private candidatePermissionSql(requiresUpdate: boolean): string {
    const codes = requiresUpdate
      ? 'candidate_permission.code IN (:candidateReadCode,:candidateUpdateCode) ' +
        'GROUP BY candidate_role.user_id HAVING COUNT(DISTINCT candidate_permission.code)=2'
      : 'candidate_permission.code = :candidateReadCode';
    return (
      'EXISTS (SELECT 1 FROM sys_user_role candidate_role ' +
      "JOIN sys_role candidate_role_detail ON candidate_role_detail.id=candidate_role.role_id AND candidate_role_detail.status='ACTIVE' " +
      'JOIN sys_role_permission candidate_grant ON candidate_grant.role_id=candidate_role_detail.id ' +
      "JOIN sys_permission candidate_permission ON candidate_permission.id=candidate_grant.permission_id AND candidate_permission.status='ACTIVE' " +
      'WHERE candidate_role.user_id=candidate.id AND ' +
      codes +
      ')'
    );
  }
  private candidateScopeSql(requiresUpdate: boolean): string {
    const actions = requiresUpdate
      ? "candidate_scope.action IN ('read','update') GROUP BY candidate_scope_role.user_id HAVING COUNT(DISTINCT candidate_scope.action)=2"
      : "candidate_scope.action = 'read'";
    return (
      'EXISTS (SELECT 1 FROM sys_user_role candidate_scope_role ' +
      "JOIN sys_role candidate_scope_role_detail ON candidate_scope_role_detail.id=candidate_scope_role.role_id AND candidate_scope_role_detail.status='ACTIVE' " +
      'JOIN sys_role_data_scope candidate_scope ON candidate_scope.role_id=candidate_scope_role_detail.id ' +
      'WHERE candidate_scope_role.user_id=candidate.id ' +
      'AND candidate_scope.resource_code=:candidateScopeKind AND ' +
      actions +
      ')'
    );
  }
  private async assertAssignable(
    kind: CrmResource,
    ownerId: string,
    row: Row,
    user: string,
  ): Promise<void> {
    const canAssign =
      (await this.permissions.hasPermission(user, 'crm:' + kind + ':assign')) ||
      (await this.scopes.hasSystemAdminRole(user));
    if (!canAssign) throw new ForbiddenException('没有分配业务负责人的权限');
    const teams = await this.scopes.getTeamIds(ownerId);
    const target = {
      ownerUserId: ownerId,
      departmentId: row.departmentId,
      teamIds: teams,
      resourceId: row.id,
    };
    if (!(await this.scopes.canAccess(user, kind, 'assign', target)))
      throw new ForbiddenException('没有向该人员分配此业务的权限');
  }
  private async assertEligibleOwner(kind: CrmResource, ownerId: string, row: Row): Promise<void> {
    const canRead = await this.permissions.hasPermission(ownerId, 'crm:' + kind + ':read');
    const canHandle = await this.permissions.hasPermission(ownerId, 'crm:' + kind + ':update');
    if (!canRead || !canHandle)
      throw new BadRequestException('目标人员缺少该业务模块的查看或处理权限');
    if (
      !(await this.scopes.getEffectiveScope(ownerId, kind, 'read')) ||
      !(await this.scopes.getEffectiveScope(ownerId, kind, 'update'))
    )
      throw new BadRequestException('目标人员尚未配置该业务的有效数据范围');
    const target = {
      ownerUserId: ownerId,
      departmentId: row.departmentId,
      teamIds: row.teamId ? [row.teamId] : [],
      resourceId: row.id,
    };
    if (
      !(await this.scopes.canAccess(ownerId, kind, 'read', target)) ||
      !(await this.scopes.canAccess(ownerId, kind, 'update', target))
    )
      throw new BadRequestException('目标人员的数据范围无法覆盖该业务');
  }
  private async linkedTargets(
    kind: CrmResource,
    row: Row,
    m: EntityManager,
    depth = 0,
    seen = new Set<string>(),
  ): Promise<LinkedTarget[]> {
    if (depth > 4) return [];
    const linked: LinkedTarget[] = [];
    for (const [field, parentKind] of Object.entries(LINKS) as Array<[string, CrmResource]>) {
      const parentId = row[field];
      if (typeof parentId !== 'string' || !parentId) continue;
      const key = parentKind + ':' + parentId;
      if (seen.has(key)) continue;
      seen.add(key);
      const parent = await this.repo(parentKind, m).findOne({ where: { id: parentId } });
      if (!parent) continue;
      linked.push({ kind: parentKind, row: parent });
      linked.push(...(await this.linkedTargets(parentKind, parent, m, depth + 1, seen)));
    }
    return linked;
  }
  private async assertCanGrantLinked(
    kind: CrmResource,
    row: Row,
    ownerId: string,
    user: string,
    m: EntityManager,
  ): Promise<OwnerAuthorization[]> {
    const shares = m.getRepository(DataShareEntity);
    const authorizations: OwnerAuthorization[] = [];
    for (const target of await this.linkedTargets(kind, row, m)) {
      if (await this.scopes.canAccess(ownerId, target.kind, 'read', this.target(target.row)))
        continue;
      if (!(await this.permissions.hasPermission(ownerId, 'crm:' + target.kind + ':read')))
        throw new BadRequestException(
          '新负责人缺少关联业务的查看权限，请先完成相关业务授权后再转交。',
        );
      if (!(await this.scopes.getEffectiveScope(ownerId, target.kind, 'read')))
        throw new BadRequestException(
          '新负责人尚未配置关联业务的数据范围，请先完成相关业务授权后再转交。',
        );
      const canGrant =
        (await this.permissions.hasPermission(user, 'crm:' + target.kind + ':share')) &&
        (await this.scopes.canAccess(user, target.kind, 'share', this.target(target.row)));
      if (!canGrant)
        throw new ForbiddenException(
          '新负责人暂时无法访问该业务关联的客户或联系人，请先完成相关业务授权。',
        );
      await shares.save(
        shares.create({
          resourceCode: target.kind,
          resourceId: target.row.id,
          action: 'read',
          granteeType: 'USER',
          granteeId: ownerId,
          grantedBy: user,
          expiresAt: null,
          source: 'OWNER_ASSIGNMENT',
          sourceResourceCode: kind,
          sourceResourceId: row.id,
        }),
      );
      authorizations.push({
        resourceCode: target.kind,
        resourceId: target.row.id,
        name: String(target.row.name ?? ''),
      });
    }
    return authorizations;
  }
  private async reconcileOwnerAuthorizations(
    kind: CrmResource,
    row: Row,
    ownerId: string,
    user: string,
    m: EntityManager,
  ): Promise<OwnerAuthorization[]> {
    await m.getRepository(DataShareEntity).delete({
      source: 'OWNER_ASSIGNMENT',
      sourceResourceCode: kind,
      sourceResourceId: row.id,
    });
    return this.assertCanGrantLinked(kind, row, ownerId, user, m);
  }
  private async ownerNames(ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((id) => typeof id === 'string' && id))];
    if (!unique.length) return new Map();
    const users = await this.db.getRepository(UserEntity).find({
      where: { id: In(unique) },
      select: { id: true, displayName: true },
    });
    return new Map(users.map((user) => [user.id, user.displayName]));
  }
  private async attachOwnerNames(rows: Row[]): Promise<Row[]> {
    if (!rows.length) return rows;
    const names = await this.ownerNames(rows.map((row) => row.ownerId));
    return rows.map((row) => ({ ...row, ownerName: names.get(row.ownerId) ?? null }));
  }
  async query(
    kind: CrmResource,
    user: string,
    m: EntityManager = this.db.manager,
    personal = false,
    relations = true,
  ) {
    await this.permit(kind, 'read', user);
    const qb = this.repo(kind, m).createQueryBuilder('record');
    if (
      (kind === 'customer' || kind === 'lead') &&
      !(await this.scopes.hasAdminAllRead(user, kind))
    )
      qb.andWhere('record.isPublicPool=0');
    await this.scopes.applyQueryScope(user, kind, 'read', qb);
    if (personal) qb.andWhere('record.ownerId = :personalUser', { personalUser: user });
    if (relations) {
      for (const [field, parent] of Object.entries(LINKS)) {
        if (!qb.expressionMap.mainAlias?.metadata.findColumnWithPropertyName(field)) continue;
        const canRead = await this.permissions.hasPermission(user, 'crm:' + parent + ':read');
        const policy = await this.scopes.getEffectiveScope(user, parent, 'read');
        if (!canRead || !policy) {
          qb.andWhere('record.' + field + ' IS NULL');
          continue;
        }
        const parentQ = await this.query(parent, user, m, false, false);
        parentQ.select('record.id');
        const renamed = parentQ
          .getQuery()
          .replace(/:([.]*)scope/g, ':$1' + field + 'Scope')
          .replaceAll(':personal', ':' + field + 'Personal');
        const params = Object.fromEntries(
          Object.entries(parentQ.getParameters()).map(([k, v]) => [
            k.replace(/^scope/, field + 'Scope').replace(/^personal/, field + 'Personal'),
            v,
          ]),
        );
        qb.andWhere(
          '(record.' + field + ' IS NULL OR record.' + field + ' IN (' + renamed + '))',
          params,
        );
      }
    }
    return qb;
  }
  private filterQuery(qb: SelectQueryBuilder<Row>, kind: CrmResource, q: CrmListDto) {
    if (q.q)
      qb.andWhere(
        kind === 'lead'
          ? '(record.name LIKE :q OR record.companyName LIKE :q OR record.contactName LIKE :q)'
          : 'record.name LIKE :q',
        { q: '%' + q.q.trim() + '%' },
      );
    for (const field of [
      'status',
      'stage',
      'customerId',
      'leadId',
      'opportunityId',
      'contactId',
      'taskId',
      'ownerId',
    ] as const) {
      if (q[field]) {
        if (!qb.expressionMap.mainAlias?.metadata.findColumnWithPropertyName(field))
          throw new BadRequestException('此列表不支持该筛选项');
        qb.andWhere('record.' + field + ' = :filter' + field, { ['filter' + field]: q[field] });
      }
    }
    return qb;
  }
  async opportunityBoard(user: string, q: CrmListDto) {
    return this.db.transaction('REPEATABLE READ', async (m) => {
      const base = this.filterQuery(await this.query('opportunity', user, m), 'opportunity', q);
      const columns = [];
      for (const stage of [
        'DISCOVERY',
        'QUALIFICATION',
        'PROPOSAL',
        'NEGOTIATION',
        'WON',
        'LOST',
      ]) {
        if (q.stage && q.stage !== stage) continue;
        const column = base.clone().andWhere('record.stage=:boardStage', { boardStage: stage });
        const totals = await column
          .clone()
          .select('COUNT(*)', 'count')
          .addSelect(
            "COALESCE(SUM(CASE WHEN record.currency='CNY' THEN record.amount ELSE 0 END),0)",
            'amountCny',
          )
          .getRawOne<{ count: string; amountCny: string }>();
        const items = await column
          .orderBy('record.' + q.sortBy, q.order)
          .addOrderBy('record.id', 'ASC')
          .take(20)
          .getMany();
        columns.push({
          stage,
          count: Number(totals?.count ?? 0),
          amountCny: totals?.amountCny ?? '0.00',
          items,
          hasMore: Number(totals?.count ?? 0) > items.length,
        });
      }
      return {
        columns,
        cardLimit: 20,
        amountCurrency: 'CNY',
        generatedAt: new Date().toISOString(),
      };
    });
  }
  async leadSources(user: string, q: CrmListDto) {
    return this.db.transaction('REPEATABLE READ', async (m) => {
      const base = this.filterQuery(await this.query('lead', user, m), 'lead', q);
      const source = "COALESCE(NULLIF(record.source,''),'未填写')";
      const totals = await base
        .clone()
        .select('COUNT(*)', 'count')
        .addSelect(
          "COALESCE(SUM(CASE WHEN record.status='CONVERTED' THEN 1 ELSE 0 END),0)",
          'convertedCount',
        )
        .getRawOne<{ count: string; convertedCount: string }>();
      const rows = await base
        .select(source, 'source')
        .addSelect('COUNT(*)', 'count')
        .addSelect("SUM(CASE WHEN record.status='CONVERTED' THEN 1 ELSE 0 END)", 'convertedCount')
        .groupBy(source)
        .orderBy('count', 'DESC')
        .addOrderBy('source', 'ASC')
        .limit(50)
        .getRawMany<{ source: string; count: string; convertedCount: string }>();
      const items: Array<{
        source: string;
        count: number;
        convertedCount: number;
        isOther?: boolean;
      }> = rows.map((r) => ({
        source: r.source,
        count: Number(r.count),
        convertedCount: Number(r.convertedCount),
      }));
      const total = Number(totals?.count ?? 0),
        shown = items.reduce((n, r) => n + r.count, 0);
      if (total > shown)
        items.push({
          source: '其他来源（汇总）',
          count: total - shown,
          convertedCount:
            Number(totals?.convertedCount ?? 0) - items.reduce((n, r) => n + r.convertedCount, 0),
          isOther: true,
        });
      return { items, total, groupLimit: 50, generatedAt: new Date().toISOString() };
    });
  }
  async list(kind: CrmResource, user: string, q: CrmListDto) {
    const qb = await this.query(kind, user);
    this.filterQuery(qb, kind, q);
    const [rows, total] = await qb
      .orderBy('record.' + q.sortBy, q.order)
      .addOrderBy('record.id', 'ASC')
      .skip((q.page - 1) * q.pageSize)
      .take(q.pageSize)
      .getManyAndCount();
    return {
      items: await this.attachOwnerNames(rows),
      page: q.page,
      pageSize: q.pageSize,
      total,
      totalPages: Math.ceil(total / q.pageSize),
    };
  }
  async get(kind: CrmResource, id: string, user: string) {
    const qb = await this.query(kind, user);
    const row = await qb.andWhere('record.id = :recordId', { recordId: id }).getOne();
    if (!row) throw new NotFoundException('业务记录不存在或无权查看');
    return (await this.attachOwnerNames([row]))[0];
  }
  private async audit(
    m: EntityManager,
    kind: CrmResource,
    id: string,
    user: string,
    action: string,
    before: Row | null,
    after: Row | null,
    reason?: string,
    extra?: Record<string, unknown>,
  ) {
    const safe = (row: Row | null) =>
      row
        ? Object.fromEntries(
            [
              'id',
              'name',
              'shortName',
              'customerType',
              'industry',
              'region',
              'companyName',
              'position',
              'decisionRole',
              'ownerId',
              'departmentId',
              'teamId',
              'status',
              'stage',
              'amount',
              'estimatedAmount',
              'currency',
              'customerId',
              'leadId',
              'opportunityId',
              'taskId',
              'isPrimary',
              'priority',
              'dueAt',
              'completedAt',
              'type',
              'content',
              'occurredAt',
              'convertedCustomerId',
              'convertedContactId',
              'convertedOpportunityId',
              'convertedAt',
              'closedAt',
              'isPublicPool',
              'poolReleasedAt',
            ]
              .filter((k) => row[k] !== undefined)
              .map((k) => [k, row[k]]),
          )
        : null;
    const ownerChanged = Boolean(before && after && after.ownerId !== before.ownerId);
    let summary =
      '业务记录' +
      ({
        created: '创建',
        updated: '更新',
        deleted: '删除',
        converted: '转化',
        stage_changed: '阶段变更',
        shared: '共享',
        share_revoked: '撤销共享',
      }[action] ?? action);
    if (ownerChanged && after) {
      const names = await this.ownerNames([
        user,
        String(before?.ownerId ?? ''),
        String(after.ownerId),
      ]);
      const previousName = before?.ownerId
        ? (names.get(String(before.ownerId)) ?? '原负责人')
        : '无';
      const nextName = names.get(String(after.ownerId)) ?? '新负责人';
      summary =
        (names.get(user) ?? '操作人') +
        '将' +
        (KIND_LABELS[kind] ?? '业务') +
        '负责人由' +
        previousName +
        '变更为' +
        nextName;
    }
    await m.getRepository(OperationLogEntity).save(
      Object.assign(new OperationLogEntity(), {
        userId: user,
        action: 'crm.' + kind + '.' + action,
        resourceType: kind,
        resourceId: id,
        result: 'SUCCESS',
        summary,
        traceId: this.trace.getTraceId() ?? null,
        metadata: {
          ...(reason ? { reason } : {}),
          ...(extra ?? {}),
          ...(ownerChanged && after
            ? {
                ownership: {
                  before: {
                    ownerId: before?.ownerId ?? null,
                    departmentId: before?.departmentId ?? null,
                    teamId: before?.teamId ?? null,
                  },
                  after: {
                    ownerId: after.ownerId,
                    departmentId: after.departmentId,
                    teamId: after.teamId,
                  },
                },
              }
            : {}),
          before: safe(before),
          after: safe(after),
          changedFields: after
            ? Object.keys(after).filter(
                (key) =>
                  !['createdAt', 'updatedAt', 'deletedAt'].includes(key) &&
                  JSON.stringify(before?.[key]) !== JSON.stringify(after[key]),
              )
            : [],
        },
      }),
    );
    if (after) {
      const assigned =
        after.ownerId !== user && (ownerChanged || (action === 'created' && !before));
      const changed =
        kind === 'opportunity' && action === 'stage_changed' && after.ownerId !== user;
      if (assigned || changed)
        await notify(m, {
          recipientId: String(after.ownerId),
          eventKey: 'crm:' + (assigned ? 'assigned' : 'stage') + ':' + id + ':' + randomUUID(),
          kind: assigned ? 'ASSIGNED' : 'STAGE_CHANGED',
          title: assigned
            ? (ASSIGN_TITLES[kind] ?? '有新的业务记录分配给你')
            : '你负责的商机阶段已更新',
          resourceCode: kind,
          resourceId: id,
        });
    }
  }
  private async links(
    kind: CrmResource,
    data: Record<string, unknown>,
    user: string,
    m: EntityManager,
  ) {
    const linked: Record<string, Row> = {};
    for (const [field, parent] of Object.entries(LINKS))
      if (data[field])
        linked[field] = await this.entity(parent, String(data[field]), user, 'read', m);

    const contact = linked.contactId;
    const primaryContact = linked.primaryContactId;
    const opportunity = linked.opportunityId;
    const lead = linked.leadId;
    const task = linked.taskId;

    // Activities created from a task inherit the task's business links so that
    // execution feedback stays visible in the task detail and customer timeline.
    if (kind === 'activity' && task) {
      if (!data.customerId && task.customerId) {
        await this.entity('customer', String(task.customerId), user, 'read', m);
        data.customerId = task.customerId;
      }
      if (!data.leadId && task.leadId) {
        await this.entity('lead', String(task.leadId), user, 'read', m);
        data.leadId = task.leadId;
      }
      if (!data.opportunityId && task.opportunityId) {
        await this.entity('opportunity', String(task.opportunityId), user, 'read', m);
        data.opportunityId = task.opportunityId;
      }
      if (data.customerId && task.customerId && data.customerId !== task.customerId)
        throw new BadRequestException('跟进记录与任务的关联客户不一致');
    }

    // Activities created from a contact or opportunity inherit the customer link.
    // This keeps customer timelines, lifecycle views and AI analysis consistent.
    if (kind === 'activity' && !data.customerId) {
      const inferredCustomerId =
        contact?.customerId || opportunity?.customerId || lead?.convertedCustomerId;
      if (typeof inferredCustomerId === 'string' && inferredCustomerId) {
        await this.entity('customer', inferredCustomerId, user, 'read', m);
        data.customerId = inferredCustomerId;
      }
    }

    if (primaryContact && primaryContact.customerId !== data.customerId)
      throw new BadRequestException('主要联系人必须属于当前客户');
    if (contact && data.customerId && contact.customerId !== data.customerId)
      throw new BadRequestException('联系人与客户不匹配');
    if (opportunity && data.customerId && opportunity.customerId !== data.customerId)
      throw new BadRequestException('商机与客户不匹配');
    if (
      lead?.convertedCustomerId &&
      data.customerId &&
      lead.convertedCustomerId !== data.customerId
    )
      throw new BadRequestException('线索与客户不匹配');

    if (kind === 'activity' && !data.customerId && !data.leadId && !data.opportunityId)
      throw new BadRequestException('跟进记录必须关联客户、线索、商机或联系人');
  }
  private validateRequired(kind: CrmResource, data: Record<string, unknown>) {
    for (const key of REQUIRED[kind])
      if (data[key] === null || (typeof data[key] === 'string' && !String(data[key]).trim()))
        throw new BadRequestException('必填业务字段不能为空');
  }
  private async persist(
    kind: CrmResource,
    dto: Record<string, unknown>,
    user: string,
    m: EntityManager,
    id?: string,
  ): Promise<Row> {
    const before = id ? await this.entity(kind, id, user, 'update', m, true) : null;
    if (before && kind === 'lead' && before.status === 'CONVERTED')
      throw new ConflictException('已转化线索不可修改');
    if (before && kind === 'opportunity' && ['WON', 'LOST'].includes(String(before.stage)))
      throw new ConflictException('已关闭商机不可修改');
    const data = { ...dto };
    this.validateRequired(kind, data);
    if (kind === 'customer' && typeof data.name === 'string')
      data.normalizedName = data.name.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
    if (
      before &&
      kind === 'lead' &&
      data.status &&
      data.status !== before.status &&
      !LEAD_TRANSITIONS[String(before.status)]?.includes(String(data.status))
    )
      throw new BadRequestException('不允许此线索状态变更');
    if (
      before &&
      kind === 'task' &&
      data.status &&
      data.status !== before.status &&
      !TASK_TRANSITIONS[String(before.status)]?.includes(String(data.status))
    )
      throw new BadRequestException('不允许此任务状态变更');
    if (!before && kind === 'task' && data.status && data.status !== 'TODO')
      throw new BadRequestException('新任务必须从待处理状态开始');
    if (
      !before &&
      kind === 'lead' &&
      data.status &&
      !['NEW', 'ASSIGNED'].includes(String(data.status))
    )
      throw new BadRequestException('新线索必须从新建或已分配开始');
    const requestedOwnerId = String(data.ownerId ?? before?.ownerId ?? user);
    const ownerChanged = before ? requestedOwnerId !== before.ownerId : requestedOwnerId !== user;
    if (before && kind === 'activity' && ownerChanged)
      throw new ConflictException('历史跟进记录不能变更负责人');
    const own = await this.owner(
      requestedOwnerId,
      data.teamId === undefined ? undefined : data.teamId,
      before?.teamId ?? null,
      ownerChanged,
      m,
    );
    const row = Object.assign(this.repo(kind, m).create(), before ?? {}, data, own);
    if (kind === 'lead' && ownerChanged && String(row.status ?? 'NEW') === 'NEW')
      row.status = 'ASSIGNED';
    if (ownerChanged) {
      await this.assertAssignable(kind, requestedOwnerId, row, user);
      await this.assertEligibleOwner(kind, requestedOwnerId, row);
    }
    await this.permit(kind, before ? 'update' : 'create', user, before ?? row);
    await this.links(kind, row, user, m);
    if (!before) {
      if (kind === 'customer') row.customerCode = 'CUS-' + randomUUID().replaceAll('-', '');
      if (kind === 'lead') row.leadCode = 'LEAD-' + randomUUID().replaceAll('-', '');
      if (kind === 'opportunity') row.opportunityCode = 'OPP-' + randomUUID().replaceAll('-', '');
    }
    if (kind === 'task' && data.status !== undefined)
      row.completedAt = data.status === 'COMPLETED' ? new Date() : null;
    for (const key of ['dueAt', 'occurredAt', 'nextFollowUpAt'])
      if (typeof row[key] === 'string') row[key] = new Date(String(row[key]));
    if (kind === 'contact') {
      await this.entity(
        'customer',
        String(row.customerId),
        user,
        row.isPrimary ? 'update' : 'read',
        m,
        true,
      );
      if (row.isPrimary) {
        const old = await this.repo('contact', m).find({
          where: { customerId: String(row.customerId), isPrimary: true },
        });
        for (const previous of old) {
          if (previous.id === row.id) continue;
          await this.permit('contact', 'update', user, previous);
          const snapshot = { ...previous };
          previous.isPrimary = false;
          await this.repo('contact', m).save(previous);
          await this.audit(m, 'contact', previous.id, user, 'updated', snapshot, previous);
        }
      }
    }
    const saved = await this.repo(kind, m).save(row);
    const authorizations = ownerChanged
      ? await this.reconcileOwnerAuthorizations(kind, saved, requestedOwnerId, user, m)
      : [];
    await this.audit(
      m,
      kind,
      saved.id,
      user,
      before ? 'updated' : 'created',
      before,
      saved,
      undefined,
      authorizations.length ? { authorizations } : undefined,
    );
    return saved;
  }
  async save(kind: CrmResource, dto: object, user: string, id?: string) {
    try {
      const saved = await this.db.transaction((m) =>
        this.persist(kind, dto as Record<string, unknown>, user, m, id),
      );
      const data = dto as Record<string, unknown>;
      if (
        id &&
        ['customer', 'lead', 'opportunity'].includes(kind) &&
        (Object.hasOwn(data, 'ownerId') || Object.hasOwn(data, 'teamId'))
      ) {
        await this.jitwordSessions
          .revokeForBusiness(
            kind as 'customer' | 'lead' | 'opportunity',
            id,
            'BUSINESS_SCOPE_CHANGED',
          )
          .catch(() => {
            // The ownership change is already committed. A document-session revocation
            // failure must not turn a successful transfer into a user-visible failure;
            // the session remains blocked by the latest business authorization check.
          });
      }
      return (await this.attachOwnerNames([saved]))[0];
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string }).code === 'ER_DUP_ENTRY'
      )
        throw new ConflictException('存在重复客户或重复业务记录，请核对后重试');
      throw error;
    }
  }
  async createOpportunityInTransaction(
    dto: Record<string, unknown>,
    user: string,
    manager: EntityManager,
  ) {
    return this.persist('opportunity', dto, user, manager);
  }
  async createTaskInTransaction(
    dto: {
      name: string;
      dueAt: string;
      priority: string;
      status: string;
      customerId?: string;
      ownerId?: string;
      description?: string;
    },
    user: string,
    manager: EntityManager,
  ) {
    return this.persist('task', dto, user, manager);
  }
  private async poolPermission(kind: 'customer' | 'lead', action: string, user: string) {
    if (!(await this.permissions.hasPermission(user, `crm:${kind}:pool:${action}`)))
      throw new ForbiddenException('没有执行公海操作的权限');
  }
  async poolList(dto: LifecycleQueryDto, user: string) {
    await this.poolPermission(dto.kind, 'read', user);
    const query = this.repo(dto.kind).createQueryBuilder('record').where('record.isPublicPool=1');
    if (dto.q)
      query.andWhere('record.name LIKE :pool_search', { pool_search: '%' + dto.q.trim() + '%' });
    const [rows, total] = await query
      .orderBy('record.poolReleasedAt', 'DESC')
      .addOrderBy('record.id', 'ASC')
      .skip((dto.page - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount();
    return {
      items: rows.map((row) => ({
        id: row.id,
        name: row.name,
        kind: dto.kind,
        status: row.status,
        industry: row.industry,
        poolReleasedAt: row.poolReleasedAt,
        updatedAt: row.updatedAt,
      })),
      total,
      page: dto.page,
      pageSize: dto.pageSize,
    };
  }
  async duplicates(dto: DuplicateQueryDto, user: string) {
    const query = await this.query(dto.kind, user);
    const normal = dto.name.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
    const clauses =
      dto.kind === 'customer'
        ? ['record.normalizedName LIKE :duplicate_normal']
        : [
            "LOWER(REPLACE(record.companyName,' ','')) LIKE :duplicate_normal",
            'record.name LIKE :duplicate_name',
          ];
    if (dto.kind === 'lead' && dto.email) clauses.push('LOWER(record.email)=:duplicate_email');
    if (dto.kind === 'lead' && dto.phone) clauses.push('record.phone=:duplicate_phone');
    query.andWhere('(' + clauses.join(' OR ') + ')', {
      duplicate_normal: '%' + normal + '%',
      duplicate_name: '%' + dto.name.trim() + '%',
      duplicate_email: dto.email?.toLowerCase(),
      duplicate_phone: dto.phone,
    });
    const [rows, total] = await query
      .orderBy('record.updatedAt', 'DESC')
      .take(20)
      .getManyAndCount();
    return {
      items: rows.map((row) => ({ id: row.id, name: row.name, status: row.status })),
      total,
      scopeNote:
        '只核查当前有权读取且不在公海中的记录；无结果不代表全库不存在重复。最多展示 20 条，不自动合并。',
    };
  }
  async releaseToPool(kind: 'customer' | 'lead', id: string, dto: PoolActionDto, user: string) {
    await this.poolPermission(kind, 'release', user);
    const result = await this.db.transaction(async (m) => {
      const row = await this.entity(kind, id, user, 'read', m, true);
      await this.permit(kind, 'update', user, row);
      if (row.updatedAt.getTime() !== new Date(dto.expectedUpdatedAt).getTime())
        throw new ConflictException('记录已变化，请刷新后重新确认');
      if (kind === 'lead' && row.status === 'CONVERTED')
        throw new ConflictException('已转化线索不能回收');
      if (kind === 'customer') {
        const live = await m.query(
          "SELECT id FROM opportunity WHERE customer_id=? AND deleted_at IS NULL AND stage NOT IN ('WON','LOST') LIMIT 1",
          [id],
        );
        const contracts = await m.query(
          "SELECT id FROM contract WHERE customer_id=? AND deleted_at IS NULL AND status<>'VOID' LIMIT 1",
          [id],
        );
        const tickets = await m.query(
          "SELECT id FROM service_ticket WHERE customer_id=? AND deleted_at IS NULL AND status<>'CLOSED' LIMIT 1",
          [id],
        );
        const successPlans = await m.query(
          "SELECT id FROM customer_success_plan WHERE customer_id=? AND deleted_at IS NULL AND status NOT IN ('WON','LOST','CANCELLED') LIMIT 1",
          [id],
        );
        if (live.length || contracts.length || tickets.length || successPlans.length)
          throw new ConflictException('客户仍有商机或合同，需要先完成业务交接');
      }
      const before = { ...row };
      row.isPublicPool = true;
      row.poolReleasedAt = new Date();
      row.poolReason = dto.reason.trim();
      await this.repo(kind, m).save(row);
      await m.getRepository(DataShareEntity).delete({ resourceCode: kind, resourceId: id });
      await this.audit(m, kind, id, user, 'pool_released', before, row, dto.reason.trim());
      return { id, status: 'RELEASED' };
    });
    await this.jitwordSessions.revokeForBusiness(kind, id, 'BUSINESS_SCOPE_CHANGED');
    return result;
  }
  async claimFromPool(kind: 'customer' | 'lead', id: string, dto: PoolActionDto, user: string) {
    await this.poolPermission(kind, 'claim', user);
    await this.poolPermission(kind, 'read', user);
    const result = await this.db.transaction(async (m) => {
      const row = await this.repo(kind, m).findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!row || !row.isPublicPool) throw new ConflictException('该公海记录已被领取或不可用');
      if (row.updatedAt.getTime() !== new Date(dto.expectedUpdatedAt).getTime())
        throw new ConflictException('公海记录已变化，请刷新');
      const before = { ...row };
      Object.assign(row, await this.owner(user, null, null, false, m), {
        isPublicPool: false,
        poolReleasedAt: null,
        poolReason: null,
      });
      await this.permit(kind, 'create', user, row);
      await this.permit(kind, 'read', user, row);
      if (kind === 'lead') row.status = 'ASSIGNED';
      await this.repo(kind, m).save(row);
      await this.audit(m, kind, id, user, 'pool_claimed', before, row, dto.reason.trim());
      return row;
    });
    await this.jitwordSessions.revokeForBusiness(kind, id, 'BUSINESS_SCOPE_CHANGED');
    return result;
  }
  async remove(kind: CrmResource, id: string, user: string) {
    const result = await this.db.transaction(async (m) => {
      const row = await this.entity(kind, id, user, 'delete', m, true);
      if (kind === 'lead' && row.status === 'CONVERTED')
        throw new ConflictException('已转化线索需要保留来源记录');

      // Check every CRM-side reference, including activity.contactId and
      // opportunity.sourceLeadId. A completed historical record is still a reference.
      const referenceColumns: Record<CrmResource, string[]> = {
        customer: ['customerId'],
        contact: ['primaryContactId', 'contactId'],
        lead: ['leadId', 'sourceLeadId'],
        opportunity: ['opportunityId'],
        task: [],
        activity: [],
      };
      for (const child of Object.keys(CRM_ENTITIES) as CrmResource[]) {
        for (const col of referenceColumns[kind]) {
          if (!this.repo(child, m).metadata.findColumnWithPropertyName(col)) continue;
          if (
            await this.repo(child, m)
              .createQueryBuilder('child')
              .where('child.' + col + ' = :id', { id })
              .getCount()
          )
            throw new ConflictException('存在关联业务记录，请先解除关联或完成业务交接');
        }
      }

      const externalReferences: Partial<Record<CrmResource, string[]>> = {
        customer: [
          'SELECT id FROM quote WHERE customer_id=? LIMIT 1',
          'SELECT id FROM contract WHERE customer_id=? LIMIT 1',
          'SELECT id FROM service_ticket WHERE customer_id=? LIMIT 1',
          'SELECT id FROM customer_success_plan WHERE customer_id=? LIMIT 1',
        ],
        contact: ['SELECT id FROM service_ticket WHERE contact_id=? LIMIT 1'],
        opportunity: [
          'SELECT id FROM quote WHERE opportunity_id=? LIMIT 1',
          'SELECT id FROM contract WHERE opportunity_id=? LIMIT 1',
          'SELECT id FROM customer_success_plan WHERE opportunity_id=? LIMIT 1',
        ],
        task: ['SELECT id FROM customer_success_plan WHERE task_id=? LIMIT 1'],
      };
      for (const sql of externalReferences[kind] ?? [])
        if ((await m.query(sql, [id])).length)
          throw new ConflictException('存在关联的历史业务记录，请先完成业务交接');

      if (['customer', 'lead', 'opportunity'].includes(kind)) {
        if (
          (
            await m.query(
              'SELECT id FROM biz_document_binding WHERE business_type=? AND business_id=? LIMIT 1',
              [kind, id],
            )
          ).length ||
          (
            await m.query(
              'SELECT id FROM local_document WHERE business_type=? AND business_id=? LIMIT 1',
              [kind, id],
            )
          ).length
        )
          throw new ConflictException('该业务仍有关联文档或附件，请先解除文档关联后再删除');
      }

      await m.getRepository(DataShareEntity).delete({ resourceCode: kind, resourceId: id });
      await this.repo(kind, m).update(id, { deletedAt: new Date(), updatedAt: new Date() });
      await writeGraphEvent(m, kind, id);
      await this.audit(m, kind, id, user, 'deleted', row, null);
      return { id };
    });
    if (['customer', 'lead', 'opportunity'].includes(kind))
      await this.jitwordSessions.revokeForBusiness(
        kind as 'customer' | 'lead' | 'opportunity',
        id,
        'BUSINESS_RECORD_ARCHIVED',
      );
    return result;
  }
  async convert(id: string, dto: ConvertLeadDto, user: string) {
    try {
      const result = await this.db.transaction(async (m) => {
        const lead = await this.entity('lead', id, user, 'update', m, true);
        if (lead.status === 'CONVERTED') throw new ConflictException('该线索已完成转化');
        if (lead.status !== 'QUALIFIED')
          throw new BadRequestException('请先完成跟进和资格判断，再转化线索');
        let customer: Row;
        if (dto.customerId)
          customer = await this.entity('customer', dto.customerId, user, 'update', m, true);
        else
          customer = await this.persist(
            'customer',
            {
              name: lead.companyName,
              industry: lead.industry,
              source: lead.source,
              ownerId: lead.ownerId,
              teamId: lead.teamId,
              status: 'PROSPECT',
            },
            user,
            m,
          );
        const contact = await this.persist(
          'contact',
          {
            customerId: customer.id,
            name: lead.contactName,
            phone: lead.phone,
            email: lead.email,
            ownerId: lead.ownerId,
            teamId: lead.teamId,
            isPrimary: !(await this.repo('contact', m).count({
              where: { customerId: customer.id, isPrimary: true },
            })),
          },
          user,
          m,
        );
        const opportunity = dto.createOpportunity
          ? await this.persist(
              'opportunity',
              {
                customerId: customer.id,
                primaryContactId: contact.id,
                name: dto.opportunityName || lead.name,
                amount: lead.estimatedAmount,
                ownerId: lead.ownerId,
                teamId: lead.teamId,
              },
              user,
              m,
            )
          : null;
        if (opportunity) {
          opportunity.sourceLeadId = id;
          await this.repo('opportunity', m).save(opportunity);
        }
        const before = { ...lead };
        Object.assign(lead, {
          status: 'CONVERTED',
          convertedCustomerId: customer.id,
          convertedContactId: contact.id,
          convertedOpportunityId: opportunity?.id ?? null,
          convertedAt: new Date(),
          convertedBy: user,
        });
        await this.repo('lead', m).save(lead);
        await this.audit(m, 'lead', id, user, 'converted', before, lead);
        return { lead, customer, contact, opportunity };
      });
      await this.jitwordSessions.revokeForBusiness('lead', id, 'LEAD_CONVERTED');
      return result;
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string }).code === 'ER_DUP_ENTRY'
      )
        throw new ConflictException('已存在同名客户，请选择已有客户后转化');
      throw error;
    }
  }
  async stage(id: string, dto: ChangeStageDto, user: string) {
    const result = await this.db.transaction(async (m) => {
      const row = await this.entity('opportunity', id, user, 'update', m, true);
      if (['WON', 'LOST'].includes(String(row.stage))) throw new ConflictException('商机已关闭');
      const next = STAGES[STAGES.indexOf(String(row.stage)) + 1];
      if (dto.stage !== 'LOST' && dto.stage !== next)
        throw new BadRequestException('请按销售阶段顺序推进商机');
      if (['WON', 'LOST'].includes(dto.stage) && !dto.reason?.trim())
        throw new BadRequestException('成交或丢单必须填写原因');
      if (dto.stage === 'WON' && (!row.expectedCloseDate || String(row.amount) === '0.00'))
        throw new BadRequestException('成交前请填写金额和预计成交日期');
      const before = { ...row };
      row.stage = dto.stage;
      row.probability = (
        {
          DISCOVERY: 10,
          QUALIFICATION: 25,
          PROPOSAL: 50,
          NEGOTIATION: 75,
          WON: 100,
          LOST: 0,
        } as Record<string, number>
      )[dto.stage];
      if (['WON', 'LOST'].includes(dto.stage)) {
        row.closedAt = new Date();
        row.closeReason = dto.reason!.trim();
      }
      await this.repo('opportunity', m).save(row);
      await this.audit(m, 'opportunity', id, user, 'stage_changed', before, row);
      return row;
    });
    if (['WON', 'LOST'].includes(dto.stage))
      await this.jitwordSessions.revokeForBusiness('opportunity', id, 'OPPORTUNITY_CLOSED');
    return result;
  }
  async share(kind: CrmResource, id: string, dto: ShareCrmDto, user: string) {
    const result = await this.db.transaction(async (m) => {
      const row = await this.entity(kind, id, user, 'share', m, true);
      await this.permit(kind, dto.action, user, row);
      if (
        !(await m
          .getRepository(UserEntity)
          .findOne({ where: { id: dto.userId, status: 'ACTIVE' } }))
      )
        throw new BadRequestException('共享用户不存在或已停用');
      if (dto.expiresAt && new Date(dto.expiresAt).getTime() <= Date.now())
        throw new BadRequestException('共享到期时间必须晚于当前时间');
      const repo = m.getRepository(DataShareEntity);
      await repo.delete({
        resourceCode: kind,
        resourceId: id,
        action: dto.action,
        granteeType: 'USER',
        granteeId: dto.userId,
      });
      const share = await repo.save(
        repo.create({
          resourceCode: kind,
          resourceId: id,
          action: dto.action,
          granteeType: 'USER',
          granteeId: dto.userId,
          grantedBy: user,
          expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
        }),
      );
      await this.audit(m, kind, id, user, 'shared', row, row);
      return { id: share.id, expiresAt: share.expiresAt };
    });
    if (['lead', 'customer', 'opportunity'].includes(kind))
      await this.jitwordSessions.revokeForUserBusiness(
        dto.userId,
        kind as 'lead' | 'customer' | 'opportunity',
        id,
        'BUSINESS_SHARE_CHANGED',
      );
    return result;
  }
  async listShares(kind: CrmResource, id: string, user: string) {
    await this.entity(kind, id, user, 'share');
    const shares = await this.db.getRepository(DataShareEntity).find({
      where: { resourceCode: kind, resourceId: id, granteeType: 'USER' },
      order: { createdAt: 'DESC' },
      take: 100,
    });
    const peopleIds = [
      ...new Set(
        shares
          .flatMap((share) => [share.granteeId, share.grantedBy])
          .filter((personId): personId is string => Boolean(personId)),
      ),
    ];
    const people = peopleIds.length
      ? await this.db.getRepository(UserEntity).find({
          where: { id: In(peopleIds) },
          select: { id: true, displayName: true, status: true },
        })
      : [];
    const names = new Map(people.map((person) => [person.id, person.displayName]));
    const statuses = new Map(people.map((person) => [person.id, person.status]));
    const now = Date.now();
    return shares.map((share) => ({
      id: share.id,
      granteeId: share.granteeId,
      granteeName: names.get(share.granteeId) ?? null,
      granteeStatus: statuses.get(share.granteeId) ?? null,
      action: share.action,
      grantedBy: share.grantedBy,
      grantedByName: share.grantedBy ? (names.get(share.grantedBy) ?? null) : null,
      expiresAt: share.expiresAt,
      expired: Boolean(share.expiresAt && share.expiresAt.getTime() <= now),
      createdAt: share.createdAt,
    }));
  }
  async revokeShare(kind: CrmResource, id: string, shareId: string, user: string) {
    const result = await this.db.transaction(async (m) => {
      const row = await this.entity(kind, id, user, 'share', m, true);
      const share = await m.getRepository(DataShareEntity).findOne({
        where: { id: shareId, resourceCode: kind, resourceId: id },
      });
      if (!share) throw new NotFoundException('共享记录不存在');
      await m.getRepository(DataShareEntity).delete({ id: shareId });
      await this.audit(m, kind, id, user, 'share_revoked', row, row);
      return { id: shareId, granteeId: share.granteeId };
    });
    if (['lead', 'customer', 'opportunity'].includes(kind))
      await this.jitwordSessions.revokeForUserBusiness(
        result.granteeId,
        kind as 'lead' | 'customer' | 'opportunity',
        id,
        'BUSINESS_SHARE_REVOKED',
      );
    return { id: result.id };
  }
  async history(kind: CrmResource, id: string, user: string, q: CrmListDto) {
    await this.get(kind, id, user);
    const [rows, total] = await this.db.getRepository(OperationLogEntity).findAndCount({
      where: { resourceType: kind, resourceId: id },
      order: { createdAt: 'DESC' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    });
    return {
      items: rows,
      page: q.page,
      pageSize: q.pageSize,
      total,
      totalPages: Math.ceil(total / q.pageSize),
    };
  }

  async collaborators(kind: string, user: string, q: CrmListDto) {
    await this.permit(kind, 'share', user);
    if (!(await this.scopes.getEffectiveScope(user, kind, 'share')))
      throw new ForbiddenException('尚未获得业务共享范围');
    const qb = this.db
      .getRepository(UserEntity)
      .createQueryBuilder('person')
      .where('person.status=:active', { active: 'ACTIVE' });
    if (q.q) qb.andWhere('person.displayName LIKE :name', { name: '%' + q.q + '%' });
    const [users, total] = await qb
      .select(['person.id', 'person.displayName'])
      .orderBy('person.displayName', 'ASC')
      .skip((q.page - 1) * q.pageSize)
      .take(q.pageSize)
      .getManyAndCount();
    return {
      items: users.map((person) => ({ id: person.id, name: person.displayName })),
      total,
      page: q.page,
      pageSize: q.pageSize,
      totalPages: Math.ceil(total / q.pageSize),
    };
  }
  async owners(
    kind: string,
    user: string,
    q: CrmListDto & { recordId?: string },
    action: 'create' | 'update',
  ) {
    await this.permit(kind, action, user);
    if (this.isCrmKind(kind) && q.recordId)
      await this.entity(kind, q.recordId, user, action === 'update' ? 'update' : 'read');
    const hasAssign =
      this.isCrmKind(kind) &&
      ((await this.permissions.hasPermission(user, 'crm:' + kind + ':assign')) ||
        (await this.scopes.hasSystemAdminRole(user)));
    const scopeAction = hasAssign ? 'assign' : action;
    const sub = this.db
      .getRepository(UserEntity)
      .createQueryBuilder('candidate')
      .select('candidate.id', 'id')
      .addSelect('candidate.id', 'ownerId')
      .addSelect('candidate.id', 'owner_id')
      .addSelect('candidate.displayName', 'name')
      .addSelect('candidate.primaryDepartmentId', 'departmentId')
      .addSelect('candidate.primaryDepartmentId', 'department_id')
      .addSelect(
        "(SELECT candidate_department.name FROM sys_department candidate_department WHERE candidate_department.id=candidate.primary_department_id AND candidate_department.status='ACTIVE' AND candidate_department.deleted_at IS NULL)",
        'departmentName',
      )
      .addSelect('NULL', 'teamId')
      .where('candidate.status = :active', { active: 'ACTIVE' })
      .andWhere('candidate.deletedAt IS NULL')
      .andWhere(
        "(candidate.primary_department_id IS NULL OR EXISTS (SELECT 1 FROM sys_department candidate_department WHERE candidate_department.id=candidate.primary_department_id AND candidate_department.status='ACTIVE' AND candidate_department.deleted_at IS NULL))",
      )
      .andWhere(this.candidatePermissionSql(kind !== 'payment'), {
        candidateReadCode: 'crm:' + kind + ':read',
        candidateUpdateCode: 'crm:' + kind + ':update',
      })
      .andWhere(this.candidateScopeSql(kind !== 'payment'), { candidateScopeKind: kind });
    if (this.isCrmKind(kind) && !hasAssign)
      sub.andWhere('candidate.id = :candidateSelfOnly', { candidateSelfOnly: user });
    if (q.q)
      sub.andWhere(
        "(candidate.display_name LIKE :ownerSearch OR EXISTS (SELECT 1 FROM sys_department candidate_department WHERE candidate_department.id=candidate.primary_department_id AND candidate_department.status='ACTIVE' AND candidate_department.deleted_at IS NULL AND candidate_department.name LIKE :ownerSearch))",
        { ownerSearch: '%' + q.q + '%' },
      );
    const qb = this.db
      .createQueryBuilder()
      .from('(' + sub.getQuery() + ')', 'record')
      .setParameters(sub.getParameters());
    try {
      await this.scopes.applyQueryScope(user, kind, scopeAction, qb, { recordShare: false });
    } catch (error) {
      if (error instanceof ForbiddenException)
        return {
          items: [],
          total: 0,
          page: q.page,
          pageSize: q.pageSize,
          totalPages: 0,
        };
      throw error;
    }
    const total = Number(
      (await qb.clone().select('COUNT(*)', 'total').getRawOne<{ total: string }>())?.total ?? 0,
    );
    const items = await qb
      .select('record.id', 'id')
      .addSelect('record.name', 'name')
      .addSelect('record.departmentId', 'departmentId')
      .addSelect('record.departmentName', 'departmentName')
      .orderBy('record.name', 'ASC')
      .addOrderBy('record.departmentName', 'ASC')
      .addOrderBy('record.id', 'ASC')
      .offset((q.page - 1) * q.pageSize)
      .limit(q.pageSize)
      .getRawMany<{
        id: string;
        name: string;
        departmentId: string | null;
        departmentName: string | null;
      }>();
    return {
      items,
      total,
      page: q.page,
      pageSize: q.pageSize,
      totalPages: Math.ceil(total / q.pageSize),
    };
  }

  async previewOwnerTransfer(kind: string, id: string, ownerId: string, user: string) {
    if (!this.isCrmKind(kind)) throw new BadRequestException('此业务不支持预览负责人转交');
    const row = await this.entity(kind, id, user, 'update');
    const owner = await this.db
      .getRepository(UserEntity)
      .findOne({ where: { id: ownerId, status: 'ACTIVE', deletedAt: IsNull() } });
    if (!owner) throw new BadRequestException('负责人不存在或已停用');
    const own = await this.owner(ownerId, undefined, row.teamId, true, this.db.manager);
    const next = Object.assign(this.repo(kind).create(), row, own);
    if (ownerId !== row.ownerId) {
      await this.assertAssignable(kind, ownerId, next, user);
      await this.assertEligibleOwner(kind, ownerId, next);
    }
    const authorizations: OwnerAuthorization[] = [];
    for (const target of await this.linkedTargets(kind, next, this.db.manager)) {
      if (await this.scopes.canAccess(ownerId, target.kind, 'read', this.target(target.row)))
        continue;
      if (!(await this.permissions.hasPermission(ownerId, 'crm:' + target.kind + ':read')))
        throw new BadRequestException(
          '新负责人缺少关联业务的查看权限，请先完成相关业务授权后再转交。',
        );
      if (!(await this.scopes.getEffectiveScope(ownerId, target.kind, 'read')))
        throw new BadRequestException(
          '新负责人尚未配置关联业务的数据范围，请先完成相关业务授权后再转交。',
        );
      const canGrant =
        (await this.permissions.hasPermission(user, 'crm:' + target.kind + ':share')) &&
        (await this.scopes.canAccess(user, target.kind, 'share', this.target(target.row)));
      if (!canGrant)
        throw new ForbiddenException(
          '新负责人暂时无法访问该业务关联的客户或联系人，请先完成相关业务授权。',
        );
      authorizations.push({
        resourceCode: target.kind,
        resourceId: target.row.id,
        name: String(target.row.name ?? ''),
      });
    }
    return {
      ownerId,
      ownerName: owner.displayName,
      canTransfer: true,
      authorizations,
    };
  }

  async dashboard(user: string, requested?: 'SELF' | 'TEAM' | 'ALL', manager = this.db.manager) {
    const admin =
      (await this.scopes.hasSystemAdminRole(user)) &&
      (await this.permissions.hasPermission(user, 'bi:overview:read'));
    const perspective = requested ?? (admin ? 'ALL' : 'SELF');
    if (perspective === 'ALL' && !admin) throw new ForbiddenException('没有全公司经营数据读取权限');
    const unavailable: string[] = [];
    const q = async (kind: CrmResource) => {
      if (
        !(await this.permissions.hasPermission(user, 'crm:' + kind + ':read')) ||
        !(await this.scopes.getEffectiveScope(user, kind, 'read'))
      ) {
        unavailable.push(kind);
        return null;
      }
      return this.query(kind, user, manager, perspective === 'SELF');
    };
    const customers = await q('customer'),
      leads = await q('lead'),
      opportunities = await q('opportunity'),
      tasks = await q('task'),
      activities = await q('activity');
    await q('contact');
    const businessDate = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 7);
    const since = new Date(businessDate + '-01T00:00:00+08:00');
    const funnel = opportunities
      ? await opportunities
          .clone()
          .select('record.stage', 'stage')
          .addSelect('COUNT(*)', 'count')
          .addSelect(
            "COALESCE(SUM(CASE WHEN record.currency = 'CNY' THEN record.amount ELSE 0 END),0)",
            'amount',
          )
          .groupBy('record.stage')
          .getRawMany<{ stage: string; count: string; amount: string }>()
      : [];

    // Six-month workspace trends are calculated from the same permission- and
    // data-scope-filtered query builders used by the KPI cards above.
    const trendNow = new Date();
    const localNow = new Date(trendNow.getTime() + 8 * 3600000);
    const trendFrom = new Date(
      Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth() - 5, 1) - 8 * 3600000,
    );
    const monthKeys = Array.from({ length: 6 }, (_, index) =>
      new Date(Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth() - 5 + index, 1))
        .toISOString()
        .slice(0, 7),
    );
    const monthlyTrends = monthKeys.map((month) => ({
      month,
      customerCount: customers ? 0 : null,
      leadCount: leads ? 0 : null,
      opportunityCount: opportunities ? 0 : null,
    }));
    const fillMonthlyCount = async (
      query: typeof customers,
      field: 'customerCount' | 'leadCount' | 'opportunityCount',
    ) => {
      if (!query) return;
      const monthExpression = "DATE_FORMAT(CONVERT_TZ(record.createdAt,'+00:00','+08:00'),'%Y-%m')";
      const rows = await query
        .clone()
        .andWhere(
          'record.createdAt >= :workspaceTrendFrom AND record.createdAt <= :workspaceTrendNow',
          {
            workspaceTrendFrom: trendFrom,
            workspaceTrendNow: trendNow,
          },
        )
        .select(monthExpression, 'month')
        .addSelect('COUNT(*)', 'count')
        .groupBy(monthExpression)
        .getRawMany<{ month: string; count: string }>();
      for (const row of rows) {
        const month = monthlyTrends.find((item) => item.month === row.month);
        if (month) month[field] = Number(row.count);
      }
    };
    await fillMonthlyCount(customers, 'customerCount');
    await fillMonthlyCount(leads, 'leadCount');
    await fillMonthlyCount(opportunities, 'opportunityCount');

    const taskStatusDistribution = tasks
      ? (
          await tasks
            .clone()
            .select('record.status', 'status')
            .addSelect('COUNT(*)', 'count')
            .groupBy('record.status')
            .orderBy('record.status', 'ASC')
            .getRawMany<{ status: string; count: string }>()
        ).map((row) => ({ status: row.status, count: Number(row.count) }))
      : null;
    const leadSourceExpression = "COALESCE(NULLIF(record.source,''),'未填写')";
    const leadSourceDistribution = leads
      ? (
          await leads
            .clone()
            .select(leadSourceExpression, 'source')
            .addSelect('COUNT(*)', 'count')
            .groupBy(leadSourceExpression)
            .orderBy('count', 'DESC')
            .addOrderBy('source', 'ASC')
            .limit(8)
            .getRawMany<{ source: string; count: string }>()
        ).map((row) => ({ source: row.source, count: Number(row.count) }))
      : null;

    return {
      perspective,
      customerCount: customers ? await customers.clone().getCount() : 0,
      newCustomerCount: customers
        ? await customers.clone().andWhere('record.createdAt >= :since', { since }).getCount()
        : 0,
      leadCount: leads ? await leads.clone().getCount() : 0,
      followingLeadCount: leads
        ? await leads
            .clone()
            .andWhere('record.status IN (:...states)', {
              states: ['NEW', 'ASSIGNED', 'FOLLOWING', 'QUALIFIED'],
            })
            .getCount()
        : 0,
      opportunityCount: opportunities ? await opportunities.clone().getCount() : 0,
      openAmount: opportunities
        ? ((
            await opportunities
              .clone()
              .andWhere('record.stage NOT IN (:...closed)', { closed: ['WON', 'LOST'] })
              .andWhere('record.currency = :reportCurrency', { reportCurrency: 'CNY' })
              .select('COALESCE(SUM(record.amount),0)', 'amount')
              .getRawOne<{ amount: string }>()
          )?.amount ?? '0.00')
        : '0.00',
      wonAmount: funnel.find((f) => f.stage === 'WON')?.amount ?? '0.00',
      wonCount: Number(funnel.find((f) => f.stage === 'WON')?.count ?? 0),
      taskCount: tasks
        ? await tasks
            .clone()
            .andWhere('record.status IN (:...states)', { states: ['TODO', 'IN_PROGRESS'] })
            .getCount()
        : 0,
      overdueTaskCount: tasks
        ? await tasks
            .clone()
            .andWhere('record.status IN (:...states)', { states: ['TODO', 'IN_PROGRESS'] })
            .andWhere('record.dueAt < :now', { now: new Date() })
            .getCount()
        : 0,
      funnel: funnel.map((f) => ({ ...f, count: Number(f.count) })),
      monthlyTrends,
      taskStatusDistribution,
      leadSourceDistribution,
      tasks: tasks
        ? await tasks
            .clone()
            .andWhere('record.status IN (:...states)', { states: ['TODO', 'IN_PROGRESS'] })
            .orderBy('record.dueAt', 'ASC')
            .take(6)
            .getMany()
        : [],
      activities: activities
        ? await activities.clone().orderBy('record.occurredAt', 'DESC').take(6).getMany()
        : [],
      unavailable,
      generatedAt: new Date().toISOString(),
    };
  }
}
