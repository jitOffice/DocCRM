import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID, createHash } from 'node:crypto';
import { writeGraphEvent } from '../graph/graph-outbox.subscriber';
import {
  DataSource,
  EntityManager,
  In,
  IsNull,
  Repository,
  QueryFailedError,
  type SelectQueryBuilder,
  type ObjectLiteral,
} from 'typeorm';
import { CrmService } from '../crm/crm.service';
import { OwnedEntity } from '../crm/entities/owned.entity';
import { CustomerEntity } from '../crm/entities/customer.entity';
import { DataScopeService } from '../rbac/data-scope.service';
import { PermissionService } from '../rbac/permission.service';
import { notify } from '../notifications/writer';
import { UsersService } from '../users/users.service';
import { AuditService } from '../logging/audit.service';
import { TraceContextService } from '../common/utils/trace-context.service';
import { JitwordSessionService } from '../jitword/jitword-session.service';
import { OperationLogEntity } from '../database/entities/operation-log.entity';
import { DataShareEntity } from '../database/entities/data-share.entity';
import { UserEntity } from '../database/entities/user.entity';
import { ApprovalTemplateEntity } from '../approvals/approval.entities';
import { QuoteEntity } from './entities/quote.entity';
import { QuoteRevisionEntity } from './entities/quote_revision.entity';
import { ContractEntity } from './entities/contract.entity';
import { ContractRevisionEntity } from './entities/contract_revision.entity';
import { PaymentPlanEntity } from './entities/payment_plan.entity';
import { PaymentReceiptEntity } from './entities/payment_receipt.entity';
import { calculateQuote, money, scaled, type QuoteLineInput } from './decimal';
import {
  type CreateQuoteDto,
  type CreateContractDto,
  type CreatePaymentPlanDto,
  type CreateReceiptDto,
  type FinanceListDto,
  type FinanceStatusDto,
} from './finance.dto';

export type FinanceKind = 'quote' | 'contract' | 'payment' | 'receipt';
type Row = OwnedEntity & { name: string; [key: string]: unknown };
const ENTITIES = {
  quote: QuoteEntity,
  contract: ContractEntity,
  payment: PaymentPlanEntity,
  receipt: PaymentReceiptEntity,
};
const resource = (kind: FinanceKind) => (kind === 'receipt' ? 'payment' : kind);
const ASSIGN_TITLES: Record<string, string> = {
  quote: '你有一条新的待处理报价',
  contract: '你有一条新的待处理合同',
  payment: '你有一条新的待回款计划',
};
const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

@Injectable()
export class FinanceService {
  constructor(
    private readonly db: DataSource,
    private readonly scopes: DataScopeService,
    private readonly permissions: PermissionService,
    private readonly crm: CrmService,
    private readonly users: UsersService,
    private readonly trace: TraceContextService,
    private readonly auditLog: AuditService,
    private readonly jitwordSessions: JitwordSessionService,
  ) {}
  private repo(kind: FinanceKind, m: EntityManager = this.db.manager): Repository<Row> {
    return m.getRepository(ENTITIES[kind]) as unknown as Repository<Row>;
  }
  private target(row: OwnedEntity) {
    return {
      resourceId: row.id,
      ownerUserId: row.ownerId,
      departmentId: row.departmentId,
      teamIds: row.teamId ? [row.teamId] : [],
    };
  }
  private async permit(kind: FinanceKind, action: string, user: string, row?: OwnedEntity) {
    const code = 'crm:' + resource(kind) + ':' + action;
    if (!(await this.permissions.hasPermission(user, code)))
      throw new ForbiddenException('没有执行此业务操作的权限');
    if (row)
      try {
        await this.scopes.assertCanAccess(user, resource(kind), action, this.target(row));
      } catch (error) {
        await this.auditLog.record({
          userId: user,
          action: 'authz.denied',
          resourceType: resource(kind),
          resourceId: row.id,
          result: 'FAILURE',
          summary: '财务或业务数据范围拒绝访问',
          metadata: { requestedAction: action },
        });
        throw error;
      }
  }
  private async owner(
    userId: string,
    m: EntityManager = this.db.manager,
    beforeTeamId: string | null = null,
    ownerChanged = false,
  ) {
    const user = await m
      .getRepository(UserEntity)
      .findOne({ where: { id: userId, status: 'ACTIVE', deletedAt: IsNull() } });
    if (!user) throw new BadRequestException('负责人不存在或已停用');
    const teams = await this.scopes.getTeamIds(user.id);
    const retained =
      !ownerChanged && typeof beforeTeamId === 'string' && teams.includes(beforeTeamId)
        ? beforeTeamId
        : null;
    return {
      ownerId: user.id,
      departmentId: user.primaryDepartmentId,
      teamId: retained ?? (teams.length === 1 ? teams[0] : null),
    };
  }
  private async ownerTarget(row: OwnedEntity & { name?: string }) {
    const teams = await this.scopes.getTeamIds(String(row.ownerId));
    return {
      ownerUserId: String(row.ownerId),
      departmentId: row.departmentId,
      teamIds: teams,
      resourceId: row.id,
    };
  }
  private async assertFinanceOwnerEligible(kind: FinanceKind, ownerId: string, row: Row) {
    const code = resource(kind);
    const requiresUpdate = kind !== 'payment';
    if (
      !(await this.permissions.hasPermission(ownerId, 'crm:' + code + ':read')) ||
      (requiresUpdate &&
        !(await this.permissions.hasPermission(ownerId, 'crm:' + code + ':update')))
    )
      throw new BadRequestException('目标人员缺少该业务模块的查看或处理权限');
    if (
      !(await this.scopes.getEffectiveScope(ownerId, code, 'read')) ||
      (requiresUpdate && !(await this.scopes.getEffectiveScope(ownerId, code, 'update')))
    )
      throw new BadRequestException('目标人员尚未配置该业务的有效数据范围');
    const target = {
      ownerUserId: ownerId,
      departmentId: row.departmentId,
      teamIds: row.teamId ? [row.teamId] : [],
      resourceId: row.id,
    };
    if (
      !(await this.scopes.canAccess(ownerId, code, 'read', target)) ||
      (requiresUpdate && !(await this.scopes.canAccess(ownerId, code, 'update', target)))
    )
      throw new BadRequestException('目标人员的数据范围无法覆盖该业务');
  }
  private async assertFinanceAssignable(
    kind: FinanceKind,
    ownerId: string,
    row: Row,
    user: string,
  ) {
    const target = {
      ownerUserId: ownerId,
      departmentId: row.departmentId,
      teamIds: row.teamId ? [row.teamId] : [],
      resourceId: row.id,
    };
    if (!(await this.scopes.canAccess(user, resource(kind), 'update', target)))
      throw new ForbiddenException('没有向该人员分配此业务的权限');
  }
  private async ensureFinanceOwnerLinks(
    kind: Exclude<FinanceKind, 'receipt'>,
    row: Row,
    ownerId: string,
    user: string,
    m: EntityManager,
  ) {
    const shares = m.getRepository(DataShareEntity);
    await shares.delete({
      source: 'OWNER_ASSIGNMENT',
      sourceResourceCode: kind,
      sourceResourceId: row.id,
    });
    const authorizations: Array<{ resourceCode: string; resourceId: string; name: string }> = [];
    const grant = async (
      code: 'customer' | 'contract',
      target: OwnedEntity & { name?: string },
    ) => {
      if (!(await this.permissions.hasPermission(ownerId, 'crm:' + code + ':read')))
        throw new BadRequestException(
          '新负责人缺少关联业务的查看权限，请先完成相关业务授权后再转交。',
        );
      if (!(await this.scopes.getEffectiveScope(ownerId, code, 'read')))
        throw new BadRequestException(
          '新负责人尚未配置关联业务的数据范围，请先完成相关业务授权后再转交。',
        );
      const canGrant =
        (await this.permissions.hasPermission(user, 'crm:' + code + ':share')) &&
        (await this.scopes.canAccess(user, code, 'share', await this.ownerTarget(target)));
      if (!canGrant)
        throw new ForbiddenException(
          '新负责人暂时无法访问该业务关联的客户或联系人，请先完成相关业务授权。',
        );
      await shares.save(
        shares.create({
          resourceCode: code,
          resourceId: target.id,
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
      authorizations.push({ resourceCode: code, resourceId: target.id, name: String(target.name) });
    };
    let customer = await m
      .getRepository(CustomerEntity)
      .findOne({ where: { id: String(row.customerId) } });
    let customerAccessible = customer
      ? await this.scopes.canAccess(ownerId, 'customer', 'read', await this.ownerTarget(customer))
      : true;
    if (customer && !customerAccessible) {
      await grant('customer', customer);
      customerAccessible = true;
    }
    if (kind === 'payment') {
      const contract = await m
        .getRepository(ContractEntity)
        .findOne({ where: { id: String(row.contractId) } });
      if (!contract) throw new ConflictException('关联合同不存在，无法转交付款计划');
      if (
        !(await this.scopes.canAccess(
          ownerId,
          'contract',
          'read',
          await this.ownerTarget(contract),
        ))
      )
        await grant('contract', contract);
      if (contract.customerId && !customerAccessible) {
        customer =
          customer ??
          (await m
            .getRepository(CustomerEntity)
            .findOne({ where: { id: String(contract.customerId) } }));
        if (customer) await grant('customer', customer);
      }
    }
    return authorizations;
  }
  private async entity(
    kind: FinanceKind,
    id: string,
    user: string,
    action = 'read',
    m: EntityManager = this.db.manager,
    lock = false,
  ) {
    const row = await this.repo(kind, m).findOne({
      where: { id },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!row) throw new NotFoundException('业务记录不存在');
    await this.permit(kind, action, user, row);
    if (kind === 'quote' || kind === 'contract')
      await this.crm.get('customer', String(row.customerId), user);
    else await this.get('contract', String(row.contractId), user);
    return row;
  }
  private subquery<T extends ObjectLiteral>(query: SelectQueryBuilder<T>, prefix: string) {
    let sql = query.select(query.alias + '.id').getQuery();
    const params: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(query.getParameters()).sort(
      (a, b) => b[0].length - a[0].length,
    )) {
      sql = sql
        .replaceAll(':...' + key, ':...' + prefix + key)
        .replace(new RegExp(':' + key + '\\b', 'g'), ':' + prefix + key);
      params[prefix + key] = value;
    }
    return { sql, params };
  }
  async query(kind: FinanceKind, user: string, m: EntityManager = this.db.manager) {
    await this.permit(kind, 'read', user);
    const q = this.repo(kind, m).createQueryBuilder('record');
    await this.scopes.applyQueryScope(user, resource(kind), 'read', q);
    if (kind === 'quote' || kind === 'contract') {
      const canReadCustomer =
        (await this.permissions.hasPermission(user, 'crm:customer:read')) &&
        Boolean(await this.scopes.getEffectiveScope(user, 'customer', 'read'));
      const sharedRecord = await this.scopes.getRecordSharePredicate(
        user,
        resource(kind),
        'read',
        'record.id',
        'financeParentShare',
      );
      if (canReadCustomer) {
        const parent = this.subquery(
          await this.crm.query('customer', user, m, false, false),
          'customer_',
        );
        q.andWhere('(record.customerId IN (' + parent.sql + ') OR ' + sharedRecord.sql + ')', {
          ...parent.params,
          ...sharedRecord.params,
        });
      } else {
        // A record-level share exposes this quote/contract only. It does not grant
        // access to the linked customer or change the receiver's customer scope.
        q.andWhere('(' + sharedRecord.sql + ')', sharedRecord.params);
      }
    } else {
      if (
        !(await this.permissions.hasPermission(user, 'crm:contract:read')) ||
        !(await this.scopes.getEffectiveScope(user, 'contract', 'read'))
      )
        return q.andWhere('1=0');
      const parent = this.subquery(await this.query('contract', user, m), 'contract_');
      q.andWhere('record.contractId IN (' + parent.sql + ')', parent.params);
    }
    return q;
  }
  async list(kind: FinanceKind, user: string, filter: FinanceListDto) {
    const q = await this.query(kind, user);
    if (filter.signedOnly || filter.availableOutcome || filter.excludeId) {
      if (kind !== 'contract') throw new BadRequestException('当前筛选仅适用于合同');
      if (filter.signedOnly) q.andWhere("record.status IN ('SIGNED','COMPLETED')");
      if (filter.availableOutcome)
        q.andWhere(
          'NOT EXISTS(SELECT 1 FROM customer_success_plan outcome WHERE outcome.outcome_contract_id=record.id)',
        );
      if (filter.excludeId)
        q.andWhere('record.id <> :exclude_contract', { exclude_contract: filter.excludeId });
    }
    if (filter.excludeStatus)
      q.andWhere('record.status <> :excludedStatus', { excludedStatus: filter.excludeStatus });
    if (filter.q) q.andWhere('record.name LIKE :search', { search: '%' + filter.q.trim() + '%' });
    for (const field of [
      'status',
      'customerId',
      'opportunityId',
      'contractId',
      'quoteId',
      'planId',
      'ownerId',
    ] as const)
      if (filter[field]) {
        if (!q.expressionMap.mainAlias?.metadata.findColumnWithPropertyName(field))
          throw new BadRequestException('此列表不支持所选筛选项');
        q.andWhere('record.' + field + ' = :filter' + field, { ['filter' + field]: filter[field] });
      }
    const [items, total] = await q
      .orderBy('record.' + filter.sortBy, filter.order)
      .addOrderBy('record.id', 'ASC')
      .skip((filter.page - 1) * filter.pageSize)
      .take(filter.pageSize)
      .getManyAndCount();
    return {
      items: await this.attachOwnerNames(items.map((row) => this.present(kind, row))),
      page: filter.page,
      pageSize: filter.pageSize,
      total,
      totalPages: Math.ceil(total / filter.pageSize),
    };
  }
  async get(kind: FinanceKind, id: string, user: string) {
    const q = await this.query(kind, user);
    const row = await q.andWhere('record.id = :recordId', { recordId: id }).getOne();
    if (!row) throw new NotFoundException('业务记录不存在或无权查看');
    return (await this.attachOwnerNames([this.present(kind, row)]))[0];
  }
  private async attachOwnerNames(rows: Row[]): Promise<Row[]> {
    const ids = [...new Set(rows.map((row) => row.ownerId).filter((id) => Boolean(id)))];
    if (!ids.length) return rows;
    const users = await this.db.getRepository(UserEntity).find({
      where: { id: In(ids) },
      select: { id: true, displayName: true },
    });
    const names = new Map(users.map((user) => [user.id, user.displayName]));
    return rows.map((row) => ({ ...row, ownerName: names.get(row.ownerId) ?? null }));
  }
  private present(kind: FinanceKind, row: Row): Row {
    if (kind !== 'payment') return row;
    return {
      ...row,
      remainingAmount: money(scaled(String(row.amount), 2) - scaled(String(row.receivedAmount), 2)),
      displayStatus:
        !['PAID', 'CANCELLED'].includes(String(row.status)) && String(row.dueDate) < today()
          ? 'OVERDUE'
          : row.status,
    };
  }
  private async audit(
    m: EntityManager,
    kind: FinanceKind,
    user: string,
    id: string,
    action: string,
    before: Row | null,
    after: Row | null,
    extra: Record<string, unknown> = {},
  ) {
    const safe = (row: Row | null) =>
      row
        ? Object.fromEntries(
            [
              'id',
              'name',
              'status',
              'approvalStatus',
              'approvalInstanceId',
              'approvalReason',
              'version',
              'ownerId',
              'departmentId',
              'customerId',
              'contractId',
              'quoteId',
              'quoteRevisionId',
              'planId',
              'amount',
              'receivedAmount',
              'netAmount',
              'taxAmount',
              'totalAmount',
              'currency',
              'dueDate',
              'signDate',
              'reversedAt',
            ]
              .filter((k) => row[k] !== undefined)
              .map((k) => [k, row[k]]),
          )
        : null;
    const ownerChanged = Boolean(before && after && after.ownerId !== before.ownerId);
    let summary =
      { quote: '报价', contract: '合同', payment: '付款计划', receipt: '回款记录' }[kind] +
      ({
        created: '创建',
        updated: '更新',
        status_changed: '状态变更',
        approval_changed: '审批状态变更',
        recorded: '登记并核销',
        reversed: '冲销',
        cancelled: '取消',
        archived: '归档',
        shared: '共享',
      }[action] ?? action);
    if (ownerChanged && after) {
      const ids = [...new Set([user, String(before?.ownerId ?? ''), String(after.ownerId)])].filter(
        Boolean,
      );
      const people = await m.getRepository(UserEntity).find({
        where: { id: In(ids) },
        select: { id: true, displayName: true },
      });
      const names = new Map(people.map((person) => [person.id, person.displayName]));
      summary =
        (names.get(user) ?? '操作人') +
        '将' +
        ({ quote: '报价', contract: '合同', payment: '付款计划', receipt: '回款记录' }[kind] ??
          '业务') +
        '负责人由' +
        (before?.ownerId ? (names.get(String(before.ownerId)) ?? '原负责人') : '无') +
        '变更为' +
        (names.get(String(after.ownerId)) ?? '新负责人');
    }
    await m.getRepository(OperationLogEntity).save(
      Object.assign(new OperationLogEntity(), {
        userId: user,
        action: 'crm.' + resource(kind) + '.' + action,
        resourceType: resource(kind),
        resourceId: id,
        result: 'SUCCESS',
        traceId: this.trace.getTraceId() ?? null,
        summary,
        metadata: {
          before: safe(before),
          after: safe(after),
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
          ...extra,
        },
      }),
    );
  }
  private async revision(m: EntityManager, kind: 'quote' | 'contract', row: Row, user: string) {
    const common = {
      ownerId: row.ownerId,
      departmentId: row.departmentId,
      teamId: row.teamId,
      version: Number(row.version),
      actorId: user,
      snapshot: JSON.parse(JSON.stringify(row)) as Record<string, unknown>,
    };
    if (kind === 'quote')
      return m
        .getRepository(QuoteRevisionEntity)
        .save(Object.assign(new QuoteRevisionEntity(), common, { quoteId: row.id }));
    return m
      .getRepository(ContractRevisionEntity)
      .save(Object.assign(new ContractRevisionEntity(), common, { contractId: row.id }));
  }
  async history(kind: FinanceKind, id: string, user: string, q: FinanceListDto) {
    await this.get(kind, id, user);
    const [items, total] = await this.db.getRepository(OperationLogEntity).findAndCount({
      where: { resourceType: resource(kind), resourceId: id },
      order: { createdAt: 'DESC' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    });
    return {
      items,
      total,
      page: q.page,
      pageSize: q.pageSize,
      totalPages: Math.ceil(total / q.pageSize),
    };
  }
  async listShares(kind: 'quote' | 'contract', id: string, user: string) {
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
  async revokeShare(kind: 'quote' | 'contract', id: string, shareId: string, user: string) {
    await this.entity(kind, id, user, 'share');
    const repo = this.db.getRepository(DataShareEntity);
    const row = await repo.findOneBy({ id: shareId, resourceCode: kind, resourceId: id });
    if (!row) throw new NotFoundException('共享记录不存在');
    await this.db.transaction(async (m) => {
      await m.getRepository(DataShareEntity).delete(row.id);
      await this.audit(m, kind, user, id, 'share_revoked', null, null, {
        shareId,
        granteeId: row.granteeId,
      });
    });
    if (kind === 'contract')
      await this.jitwordSessions.revokeForUserBusiness(
        row.granteeId,
        'contract',
        id,
        'BUSINESS_SHARE_REVOKED',
      );
    return { id: shareId };
  }
  private async links(data: Record<string, unknown>, user: string) {
    const customer = await this.crm.get('customer', String(data.customerId), user);
    if (data.opportunityId) {
      const opportunity = await this.crm.get('opportunity', String(data.opportunityId), user);
      if (opportunity.customerId !== customer.id) throw new BadRequestException('商机与客户不匹配');
    }
  }
  private versionGuard(before: Row, expectedVersion: unknown) {
    if (Number(before.version) !== expectedVersion)
      throw new ConflictException('内容已被其他人更新，请刷新后重试');
  }
  private assertNotApproving(row: Row) {
    if (row.approvalStatus === 'PENDING')
      throw new ConflictException('业务正在审批中，请先撤回再修改或归档');
  }
  private validateQuoteTransition(row: Row, status: string) {
    const allowed: Record<string, string[]> = {
      DRAFT: ['SENT'],
      SENT: ['ACCEPTED', 'REJECTED', 'EXPIRED'],
      ACCEPTED: [],
      REJECTED: [],
      EXPIRED: [],
    };
    if (!allowed[String(row.status)]?.includes(status))
      throw new BadRequestException('不允许此报价状态流转');
    if (status === 'SENT' && (!row.validUntil || String(row.validUntil) < today()))
      throw new BadRequestException('发送前请填写尚未过期的报价有效期');
    if (status === 'EXPIRED' && row.validUntil && String(row.validUntil) >= today())
      throw new BadRequestException('报价尚未到期');
  }
  private async guardQuoteBinding(m: EntityManager, quoteId: unknown, currentId: string) {
    if (!quoteId) return;
    const quote = await m
      .getRepository(QuoteEntity)
      .findOne({ where: { id: String(quoteId) }, lock: { mode: 'pessimistic_write' } });
    if (!quote) throw new ConflictException('报价记录不存在，不能继续提交合同');
    const duplicate = await this.repo('contract', m)
      .createQueryBuilder('bound')
      .where('bound.quoteId=:bindingQuote', { bindingQuote: quote.id })
      .andWhere("bound.status <> 'VOID'")
      .andWhere('bound.id <> :bindingCurrent', { bindingCurrent: currentId })
      .getCount();
    if (duplicate)
      throw new ConflictException('该报价已关联其他有效合同，请核查原合同，不能重复提交');
  }
  async beginApproval(
    m: EntityManager,
    kind: 'quote' | 'contract',
    id: string,
    user: string,
    version: number,
  ) {
    const row = await this.entity(kind, id, user, 'update', m, true);
    await this.permit(kind, 'read', user, row);
    this.assertNotApproving(row);
    this.versionGuard(row, version);
    if (row.status !== 'DRAFT') throw new ConflictException('只有业务草稿可以提交审批');
    if (kind === 'quote') this.validateQuoteTransition(row, 'SENT');
    if (kind === 'contract') await this.guardQuoteBinding(m, row.quoteId, row.id);
    return row;
  }
  async validateApproval(
    m: EntityManager,
    kind: 'quote' | 'contract',
    id: string,
    instanceId: string,
    version: number,
  ) {
    const row = await this.repo(kind, m).findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (
      !row ||
      row.version !== version ||
      row.status !== 'DRAFT' ||
      row.approvalStatus !== 'PENDING' ||
      row.approvalInstanceId !== instanceId
    )
      throw new ConflictException('业务内容或审批状态已变化，请撤回并核查后重新提交');
    return row;
  }
  /** Internal engine adapter. Called only inside the same transaction as the locked instance. */
  async applyApproval(
    m: EntityManager,
    kind: 'quote' | 'contract',
    id: string,
    instanceId: string,
    version: number,
    status: string,
    reason: string,
    user: string,
  ) {
    const row =
      status === 'PENDING'
        ? await this.repo(kind, m).findOneOrFail({
            where: { id },
            lock: { mode: 'pessimistic_write' },
          })
        : await this.validateApproval(m, kind, id, instanceId, version);
    const before = { ...row };
    if (status === 'APPROVED' && kind === 'quote') {
      this.validateQuoteTransition(row, 'SENT');
      row.status = 'SENT';
    }
    row.approvalStatus = status;
    row.approvalInstanceId = instanceId;
    row.approvalReason = reason.trim() || null;
    await this.repo(kind, m).save(row);
    await this.audit(m, kind, user, id, 'approval_changed', before, row, {
      approvalStatus: status,
      instanceId,
      reason,
    });
    return row;
  }
  async saveQuote(dto: CreateQuoteDto | Record<string, unknown>, user: string, id?: string) {
    return this.db.transaction(async (m) => {
      const before = id ? await this.entity('quote', id, user, 'update', m, true) : null;
      const data = { ...(before ?? {}), ...dto } as Record<string, unknown>;
      if (before) this.versionGuard(before, (dto as Record<string, unknown>).expectedVersion);
      if (before) this.assertNotApproving(before);
      if (typeof data.name !== 'string' || !data.name.trim() || !Array.isArray(data.items))
        throw new BadRequestException('请完整填写报价名称和明细');
      if (data.currency === null) throw new BadRequestException('请选择有效币种');
      await this.links(data, user);
      const ownerId = String(data.ownerId ?? user);
      const ownerChanged = before ? ownerId !== before.ownerId : ownerId !== user;
      const own = await this.owner(ownerId, m, before?.teamId ?? null, ownerChanged);
      const row = Object.assign(
        this.repo('quote', m).create(),
        before ?? {},
        data,
        own,
        calculateQuote(data.items as unknown as QuoteLineInput[]),
        {
          quoteCode: before?.quoteCode ?? 'QUO-' + randomUUID().replaceAll('-', ''),
          currency: data.currency ?? 'CNY',
          status: 'DRAFT',
          approvalStatus: 'DRAFT',
          version: Number(before?.version ?? 0) + 1,
        },
      );
      delete row.expectedVersion;
      if (ownerChanged) {
        await this.assertFinanceAssignable('quote', ownerId, row, user);
        await this.assertFinanceOwnerEligible('quote', ownerId, row);
      }
      await this.permit('quote', before ? 'update' : 'create', user, before ?? row);
      const saved = await this.repo('quote', m).save(row);
      const authorizations = ownerChanged
        ? await this.ensureFinanceOwnerLinks('quote', saved, ownerId, user, m)
        : [];
      await this.revision(m, 'quote', saved, user);
      await this.audit(
        m,
        'quote',
        user,
        saved.id,
        before ? 'updated' : 'created',
        before,
        saved,
        authorizations.length ? { authorizations } : {},
      );
      if (ownerChanged && ownerId !== user)
        await notify(m, {
          recipientId: ownerId,
          eventKey: 'crm:quote:assigned:' + saved.id + ':' + randomUUID(),
          kind: 'ASSIGNED',
          title: ASSIGN_TITLES.quote,
          resourceCode: 'quote',
          resourceId: saved.id,
        });
      return saved;
    });
  }
  async saveContract(dto: CreateContractDto | Record<string, unknown>, user: string, id?: string) {
    const result = await this.db.transaction(async (m) => {
      const before = id ? await this.entity('contract', id, user, 'update', m, true) : null;
      if (before) {
        this.assertNotApproving(before);
        this.versionGuard(before, (dto as Record<string, unknown>).expectedVersion);
        if (before.status !== 'DRAFT')
          throw new ConflictException('已签署或归档合同不能直接修改，请使用后续合同变更流程');
      }
      const data = { ...(before ?? {}), ...dto } as Record<string, unknown>;
      if (typeof data.name !== 'string' || !data.name.trim())
        throw new BadRequestException('请输入合同名称');
      if (data.currency === null) throw new BadRequestException('请选择有效币种');
      await this.links(data, user);
      let quoteRevisionId: string | null = null;
      if (data.quoteId) {
        const quote = await this.entity('quote', String(data.quoteId), user, 'read', m, true);
        if (
          quote.customerId !== data.customerId ||
          (data.opportunityId && quote.opportunityId && data.opportunityId !== quote.opportunityId)
        )
          throw new BadRequestException('报价与客户或商机不匹配');
        if (
          data.amount !== undefined &&
          money(scaled(String(data.amount), 2)) !== quote.totalAmount
        )
          throw new BadRequestException('合同金额必须与所选报价内容版本一致');
        if (data.currency !== undefined && data.currency !== quote.currency)
          throw new BadRequestException('合同币种与报价不一致');
        data.amount = quote.totalAmount;
        data.currency = quote.currency;
        data.opportunityId = data.opportunityId ?? quote.opportunityId;
        if (
          await this.repo('contract', m)
            .createQueryBuilder('existing')
            .where('existing.quoteId=:quoteId', { quoteId: quote.id })
            .andWhere("existing.status<>'VOID'")
            .andWhere('existing.id <> :currentId', { currentId: id ?? '' })
            .getCount()
        )
          throw new ConflictException('该报价已关联合同，请查看现有合同');
        const revision = await m
          .getRepository(QuoteRevisionEntity)
          .findOne({ where: { quoteId: quote.id, version: Number(quote.version) } });
        if (!revision) throw new ConflictException('报价内容版本缺失');
        quoteRevisionId = revision.id;
      }
      if (data.amount === undefined || data.amount === null)
        throw new BadRequestException('请输入合同金额或选择报价');
      const amount = money(scaled(String(data.amount), 2));
      if (
        data.effectiveDate &&
        data.expiryDate &&
        String(data.expiryDate) < String(data.effectiveDate)
      )
        throw new BadRequestException('合同到期日不能早于生效日');
      const ownerId = String(data.ownerId ?? user);
      const ownerChanged = before ? ownerId !== before.ownerId : ownerId !== user;
      const own = await this.owner(ownerId, m, before?.teamId ?? null, ownerChanged);
      const row = Object.assign(this.repo('contract', m).create(), before ?? {}, data, own, {
        amount,
        currency: data.currency ?? 'CNY',
        quoteRevisionId,
        contractCode: before?.contractCode ?? 'CON-' + randomUUID().replaceAll('-', ''),
        status: 'DRAFT',
        approvalStatus: 'DRAFT',
        version: Number(before?.version ?? 0) + 1,
      });
      delete row.expectedVersion;
      if (ownerChanged) {
        await this.assertFinanceAssignable('contract', ownerId, row, user);
        await this.assertFinanceOwnerEligible('contract', ownerId, row);
      }
      await this.permit('contract', before ? 'update' : 'create', user, before ?? row);
      const saved = await this.repo('contract', m).save(row);
      const authorizations = ownerChanged
        ? await this.ensureFinanceOwnerLinks('contract', saved, ownerId, user, m)
        : [];
      await this.revision(m, 'contract', saved, user);
      await this.audit(
        m,
        'contract',
        user,
        saved.id,
        before ? 'updated' : 'created',
        before,
        saved,
        authorizations.length ? { authorizations } : {},
      );
      if (ownerChanged && ownerId !== user)
        await notify(m, {
          recipientId: ownerId,
          eventKey: 'crm:contract:assigned:' + saved.id + ':' + randomUUID(),
          kind: 'ASSIGNED',
          title: ASSIGN_TITLES.contract,
          resourceCode: 'contract',
          resourceId: saved.id,
        });
      return saved;
    });
    if (id && Object.hasOwn(dto as Record<string, unknown>, 'ownerId'))
      await this.jitwordSessions
        .revokeForBusiness('contract', id, 'BUSINESS_SCOPE_CHANGED')
        .catch(() => {
          // The ownership change is committed; a session revocation failure must not
          // report the successful contract transfer as failed.
        });
    return result;
  }
  async status(kind: 'quote' | 'contract', id: string, dto: FinanceStatusDto, user: string) {
    const result = await this.db.transaction(async (m) => {
      const row = await this.entity(kind, id, user, 'update', m, true),
        before = { ...row };
      this.assertNotApproving(row);
      if (kind === 'contract' && dto.status === 'SIGNED')
        await this.guardQuoteBinding(m, row.quoteId, row.id);
      if (
        (kind === 'quote' && dto.status === 'SENT') ||
        (kind === 'contract' && dto.status === 'SIGNED')
      ) {
        const configured = await m
          .getRepository(ApprovalTemplateEntity)
          .countBy({ businessType: kind, status: 'PUBLISHED' });
        if ((configured || row.approvalInstanceId) && row.approvalStatus !== 'APPROVED')
          throw new ConflictException('请先完成业务审批');
      }
      if (kind === 'quote') {
        this.validateQuoteTransition(row, dto.status);
      } else {
        if (row.status === 'DRAFT' && dto.status === 'SIGNED') {
          if (
            !dto.signedConfirmed ||
            !row.signDate ||
            String(row.signDate) > today() ||
            !String(row.archiveReference ?? '').trim()
          )
            throw new BadRequestException(
              '请核对真实线下已签署合同，填写签署日期与原件档案编号，并明确确认',
            );
        } else if (['DRAFT', 'SIGNED'].includes(String(row.status)) && dto.status === 'VOID') {
          if (
            (
              await m.query(
                "SELECT id FROM service_ticket WHERE contract_id=? AND deleted_at IS NULL AND status<>'CLOSED' LIMIT 1",
                [id],
              )
            ).length
          )
            throw new ConflictException('请先处理关联的未关闭服务工单');
          if (
            (
              await m.query(
                "SELECT id FROM delivery_project WHERE contract_id=? AND deleted_at IS NULL AND status<>'CANCELLED' LIMIT 1",
                [id],
              )
            ).length
          )
            throw new ConflictException('请先处理关联合同的交付项目');
          if (!dto.reason?.trim()) throw new BadRequestException('作废必须填写原因');
          if (
            await this.repo('payment', m)
              .createQueryBuilder('plan')
              .where('plan.contractId=:id', { id })
              .andWhere('plan.status <> :cancelled', { cancelled: 'CANCELLED' })
              .getCount()
          )
            throw new BadRequestException('请先由财务处理或取消关联付款计划');
        } else if (row.status === 'SIGNED' && dto.status === 'COMPLETED') {
          if (
            (
              await m.query(
                "SELECT id FROM delivery_project WHERE contract_id=? AND deleted_at IS NULL AND status NOT IN ('ACCEPTED','CANCELLED') LIMIT 1",
                [id],
              )
            ).length
          )
            throw new ConflictException('交付项目尚未验收完成');
          const summary = await this.planTotals(id, m);
          if (
            scaled(summary.allocated, 2) !== scaled(String(row.amount), 2) ||
            scaled(summary.received, 2) !== scaled(String(row.amount), 2)
          )
            throw new BadRequestException('付款计划或回款尚未结清');
        } else throw new BadRequestException('不允许此合同状态流转');
      }
      row.status = dto.status;
      await this.repo(kind, m).save(row);
      await this.audit(m, kind, user, id, 'status_changed', before, row, {
        reason: dto.reason ?? null,
        signedConfirmed: dto.signedConfirmed ?? false,
      });
      return row;
    });
    if (kind === 'contract')
      await this.jitwordSessions.revokeForBusiness('contract', id, 'CONTRACT_STATUS_CHANGED');
    return result;
  }
  private async planTotals(contractId: string, m: EntityManager, exceptId?: string) {
    const q = this.repo('payment', m)
      .createQueryBuilder('plan')
      .select('COALESCE(SUM(plan.amount),0)', 'allocated')
      .addSelect('COALESCE(SUM(plan.receivedAmount),0)', 'received')
      .where('plan.contractId=:contractId', { contractId })
      .andWhere('plan.status <> :cancelled', { cancelled: 'CANCELLED' });
    if (exceptId) q.andWhere('plan.id <> :exceptId', { exceptId });
    return (
      (await q.getRawOne<{ allocated: string; received: string }>()) ?? {
        allocated: '0.00',
        received: '0.00',
      }
    );
  }
  async savePlan(dto: CreatePaymentPlanDto | Record<string, unknown>, user: string, id?: string) {
    return this.db.transaction(async (m) => {
      let initial: Row | null = null;
      if (id) initial = await this.entity('payment', id, user, 'update', m);
      const contractId = String((dto as Record<string, unknown>).contractId ?? initial?.contractId);
      const contract = await this.entity('contract', contractId, user, 'read', m, true);
      if (contract.status !== 'SIGNED')
        throw new BadRequestException('只有已登记真实签署的合同可建立或修改付款计划');
      const before = id ? await this.entity('payment', id, user, 'update', m, true) : null;
      if (before) {
        this.versionGuard(before, (dto as Record<string, unknown>).expectedVersion);
        if (before.contractId !== contractId) throw new BadRequestException('付款计划不能改绑合同');
        if (before.status !== 'PENDING' || scaled(String(before.receivedAmount), 2) !== 0n)
          throw new ConflictException('已收款或取消的计划不能直接修改');
      }
      const data = { ...(before ?? {}), ...dto } as Record<string, unknown>;
      if (
        typeof data.name !== 'string' ||
        !data.name.trim() ||
        typeof data.dueDate !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(data.dueDate)
      )
        throw new BadRequestException('请完整填写计划名称和应收日期');
      const amount = money(scaled(String(data.amount), 2));
      if (scaled(amount, 2) <= 0n) throw new BadRequestException('付款计划金额必须大于零');
      const totals = await this.planTotals(contractId, m, id);
      if (scaled(totals.allocated, 2) + scaled(amount, 2) > scaled(String(contract.amount), 2))
        throw new BadRequestException('付款计划总金额不能超过合同金额');
      const revision = await m
        .getRepository(ContractRevisionEntity)
        .findOne({ where: { contractId, version: Number(contract.version) } });
      if (!revision) throw new ConflictException('合同内容版本缺失');
      const ownerId = String(data.ownerId ?? user);
      const ownerChanged = before ? ownerId !== before.ownerId : ownerId !== user;
      const own = await this.owner(ownerId, m, before?.teamId ?? null, ownerChanged);
      const row = Object.assign(this.repo('payment', m).create(), before ?? {}, data, own, {
        amount,
        currency: contract.currency,
        receivedAmount: '0.00',
        status: 'PENDING',
        contractRevisionId: revision.id,
        version: Number(before?.version ?? 0) + 1,
      });
      delete row.expectedVersion;
      if (ownerChanged) {
        await this.assertFinanceAssignable('payment', ownerId, row, user);
        await this.assertFinanceOwnerEligible('payment', ownerId, row);
      }
      await this.permit('payment', before ? 'update' : 'create', user, before ?? row);
      const saved = await this.repo('payment', m).save(row);
      const authorizations = ownerChanged
        ? await this.ensureFinanceOwnerLinks('payment', saved, ownerId, user, m)
        : [];
      await this.audit(
        m,
        'payment',
        user,
        saved.id,
        before ? 'updated' : 'created',
        before,
        saved,
        authorizations.length ? { authorizations } : {},
      );
      if (ownerChanged && ownerId !== user)
        await notify(m, {
          recipientId: ownerId,
          eventKey: 'crm:payment:assigned:' + saved.id + ':' + randomUUID(),
          kind: 'ASSIGNED',
          title: ASSIGN_TITLES.payment,
          resourceCode: 'payment',
          resourceId: saved.id,
        });
      return saved;
    });
  }
  async record(dto: CreateReceiptDto, user: string) {
    try {
      return await this.db.transaction(async (m) => {
        const initial = await this.entity('payment', dto.planId, user, 'record', m);
        const contract = await this.entity(
          'contract',
          String(initial.contractId),
          user,
          'read',
          m,
          true,
        );
        const plan = await this.entity('payment', dto.planId, user, 'record', m, true);
        const prior = await this.repo('receipt', m).findOne({
          where: { idempotencyKey: dto.idempotencyKey },
        });
        if (prior) {
          if (
            prior.planId !== plan.id ||
            prior.amount !== money(scaled(dto.amount, 2)) ||
            prior.reference !== dto.reference ||
            (prior.receivedAt instanceof Date
              ? prior.receivedAt.getTime()
              : Date.parse(String(prior.receivedAt))) !== new Date(dto.receivedAt).getTime() ||
            (prior.note ?? null) !== (dto.note ?? null)
          )
            throw new ConflictException('幂等编号已用于不同回款');
          return prior;
        }
        if (contract.status !== 'SIGNED' || ['PAID', 'CANCELLED'].includes(String(plan.status)))
          throw new BadRequestException('合同或付款计划当前状态不能登记回款');
        const amount = scaled(dto.amount, 2),
          received = scaled(String(plan.receivedAmount), 2),
          limit = scaled(String(plan.amount), 2);
        if (amount <= 0n || received + amount > limit)
          throw new BadRequestException('实收金额必须大于零且不超过本期未收金额');
        const receivedAt = new Date(dto.receivedAt);
        if (receivedAt.getTime() > Date.now() + 60000)
          throw new BadRequestException('实际回款时间不能在未来');
        const receipt = Object.assign(this.repo('receipt', m).create(), {
          ...dto,
          receivedAt,
          amount: money(amount),
          currency: plan.currency,
          contractId: contract.id,
          name: '回款 · ' + plan.name,
          receiptCode: 'RCV-' + randomUUID().replaceAll('-', ''),
          actorId: user,
          ownerId: plan.ownerId,
          departmentId: plan.departmentId,
          teamId: plan.teamId,
        });
        await this.repo('receipt', m).save(receipt);
        const before = { ...plan };
        plan.receivedAmount = money(received + amount);
        plan.status = received + amount === limit ? 'PAID' : 'PARTIAL';
        plan.version = Number(plan.version) + 1;
        await this.repo('payment', m).save(plan);
        await this.audit(m, 'receipt', user, receipt.id, 'recorded', null, receipt, {
          referenceHash: createHash('sha256').update(dto.reference).digest('hex'),
        });
        await this.audit(m, 'payment', user, plan.id, 'updated', before, plan);
        return receipt;
      });
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string }).code === 'ER_DUP_ENTRY'
      )
        throw new ConflictException('回款凭证或幂等编号已使用，请核对后重试');
      throw error;
    }
  }
  async reverse(id: string, reason: string, user: string) {
    return this.db.transaction(async (m) => {
      const initial = await this.entity('receipt', id, user, 'reverse', m);
      const contract = await this.entity(
        'contract',
        String(initial.contractId),
        user,
        'read',
        m,
        true,
      );
      if (contract.status !== 'SIGNED')
        throw new ConflictException('当前合同状态不能冲销，请先完成合同变更核查');
      const plan = await this.entity('payment', String(initial.planId), user, 'reverse', m, true);
      const row = await this.entity('receipt', id, user, 'reverse', m, true);
      if (row.reversedAt) return row;
      if (scaled(String(plan.receivedAmount), 2) < scaled(String(row.amount), 2))
        throw new ConflictException('回款余额不一致，请联系财务核查');
      const before = { ...row },
        planBefore = { ...plan };
      row.reversedAt = new Date();
      row.reversedBy = user;
      row.reverseReason = reason;
      plan.receivedAmount = money(
        scaled(String(plan.receivedAmount), 2) - scaled(String(row.amount), 2),
      );
      plan.status = scaled(String(plan.receivedAmount), 2) === 0n ? 'PENDING' : 'PARTIAL';
      plan.version = Number(plan.version) + 1;
      await this.repo('receipt', m).save(row);
      await this.repo('payment', m).save(plan);
      await this.audit(m, 'receipt', user, id, 'reversed', before, row, { reason });
      await this.audit(m, 'payment', user, plan.id, 'updated', planBefore, plan);
      return row;
    });
  }
  async cancelPlan(id: string, reason: string, user: string) {
    return this.db.transaction(async (m) => {
      const initial = await this.entity('payment', id, user, 'update', m);
      await this.entity('contract', String(initial.contractId), user, 'read', m, true);
      const row = await this.entity('payment', id, user, 'update', m, true);
      if (scaled(String(row.receivedAmount), 2) !== 0n)
        throw new ConflictException('有未冲销回款的计划不能取消');
      const before = { ...row };
      row.status = 'CANCELLED';
      row.version = Number(row.version) + 1;
      await this.repo('payment', m).save(row);
      await this.audit(m, 'payment', user, id, 'cancelled', before, row, { reason });
      return row;
    });
  }
  async archive(kind: 'quote' | 'contract', id: string, user: string) {
    const result = await this.db.transaction(async (m) => {
      const row = await this.entity(kind, id, user, 'delete', m, true);
      this.assertNotApproving(row);
      if (row.status !== 'DRAFT') throw new ConflictException('只有草稿可以归档，正式记录必须保留');
      if (kind === 'quote' && (await this.repo('contract', m).count({ where: { quoteId: id } })))
        throw new ConflictException('报价已关联合同，不能归档');
      if (kind === 'contract') {
        const [tickets, deliveries, successPlans, documentBindings, localDocuments, payments] =
          await Promise.all([
            m.query('SELECT id FROM service_ticket WHERE contract_id=? LIMIT 1', [id]),
            m.query('SELECT id FROM delivery_project WHERE contract_id=? LIMIT 1', [id]),
            m.query(
              'SELECT id FROM customer_success_plan WHERE contract_id=? OR outcome_contract_id=? LIMIT 1',
              [id, id],
            ),
            m.query(
              "SELECT id FROM biz_document_binding WHERE business_type='contract' AND business_id=? LIMIT 1",
              [id],
            ),
            m.query(
              "SELECT id FROM local_document WHERE business_type='contract' AND business_id=? LIMIT 1",
              [id],
            ),
            this.repo('payment', m).count({ where: { contractId: id } }),
          ]);
        if (tickets.length) throw new ConflictException('合同已有服务工单记录，不能归档');
        if (deliveries.length) throw new ConflictException('合同已有交付项目记录，不能归档');
        if (successPlans.length) throw new ConflictException('合同已被客户成功计划引用，不能归档');
        if (payments) throw new ConflictException('合同存在付款计划，不能归档');
        if (documentBindings.length || localDocuments.length)
          throw new ConflictException('合同仍有关联文档或附件，请先解除文档关联后再归档');
      }
      await m.getRepository(DataShareEntity).delete({ resourceCode: kind, resourceId: id });
      await this.repo(kind, m).update(id, { deletedAt: new Date(), updatedAt: new Date() });
      await writeGraphEvent(m, kind, id);
      await this.audit(m, kind, user, id, 'archived', row, null);
      return { id };
    });
    if (kind === 'contract')
      await this.jitwordSessions.revokeForBusiness('contract', id, 'BUSINESS_RECORD_ARCHIVED');
    return result;
  }
  async versions(kind: 'quote' | 'contract', id: string, user: string, q: FinanceListDto) {
    await this.get(kind, id, user);
    const repository =
      kind === 'quote'
        ? this.db.getRepository(QuoteRevisionEntity)
        : this.db.getRepository(ContractRevisionEntity);
    const builder = repository
      .createQueryBuilder('revision')
      .where('revision.' + (kind === 'quote' ? 'quoteId' : 'contractId') + '=:id', { id });
    const [items, total] = await builder
      .orderBy('revision.version', 'DESC')
      .skip((q.page - 1) * q.pageSize)
      .take(q.pageSize)
      .getManyAndCount();
    return {
      items,
      total,
      page: q.page,
      pageSize: q.pageSize,
      totalPages: Math.ceil(total / q.pageSize),
    };
  }
  async share(
    kind: 'quote' | 'contract',
    id: string,
    granteeId: string,
    action: 'read' | 'update',
    user: string,
    expiresAt?: string,
  ) {
    const result = await this.db.transaction(async (m) => {
      const row = await this.entity(kind, id, user, 'share', m, true);
      await this.permit(kind, action, user, row);
      if (!(await this.users.findActiveById(granteeId)))
        throw new BadRequestException('共享用户不存在或已停用');
      if (expiresAt && new Date(expiresAt).getTime() <= Date.now())
        throw new BadRequestException('共享到期时间必须在未来');
      const repository = m.getRepository(DataShareEntity);
      const where = {
        resourceCode: kind,
        resourceId: id,
        granteeType: 'USER' as const,
        granteeId,
        action,
      };
      const saved = await repository.save(
        Object.assign((await repository.findOne({ where })) ?? new DataShareEntity(), where, {
          grantedBy: user,
          expiresAt: expiresAt ? new Date(expiresAt) : null,
        }),
      );
      await this.audit(m, kind, user, id, 'shared', row, row, { granteeId, action });
      return { id: saved.id };
    });
    if (kind === 'contract')
      await this.jitwordSessions.revokeForUserBusiness(
        granteeId,
        'contract',
        id,
        'BUSINESS_SHARE_CHANGED',
      );
    return result;
  }
}
