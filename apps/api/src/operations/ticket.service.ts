import { JitwordSessionService } from '../jitword/jitword-session.service';
import { AssigneeQueryService } from './assignee-query.service';
import { DeliveryAssigneesDto } from './delivery.dto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DataSource,
  EntityManager,
  In,
  type ObjectLiteral,
  type SelectQueryBuilder,
} from 'typeorm';
import { randomUUID } from 'node:crypto';
import { SuccessPlanEntity } from './success-plan.entity';
import { DeliveryService } from './delivery.service';
import { CrmService } from '../crm/crm.service';
import { FinanceService } from '../finance/finance.service';
import { DataScopeService } from '../rbac/data-scope.service';
import { PermissionService } from '../rbac/permission.service';
import { UserEntity } from '../database/entities/user.entity';
import { DepartmentEntity } from '../database/entities/department.entity';
import { OperationLogEntity } from '../database/entities/operation-log.entity';
import { notify } from '../notifications/writer';
import {
  ServiceTicketEntity as Ticket,
  ServiceTicketRecordEntity as RecordEntity,
} from './ticket.entity';
import type {
  AssignTicketDto,
  CloseTicketDto,
  CreateTicketDto,
  TicketFeedbackDto,
  TicketQueryDto,
  TicketReasonDto,
  TicketStateDto,
  UpdateTicketDto,
} from './ticket.dto';
const EDITABLE = ['NEW', 'ASSIGNED', 'IN_PROGRESS', 'WAITING'];
const NEXT: Record<string, string[]> = {
  IN_PROGRESS: ['WAITING', 'RESOLVED'],
  WAITING: ['IN_PROGRESS', 'RESOLVED'],
  RESOLVED: ['IN_PROGRESS'],
};
@Injectable()
export class TicketService {
  constructor(
    private readonly db: DataSource,
    private readonly jitwordSessions: JitwordSessionService,
    private readonly assigneeQuery: AssigneeQueryService,
    private readonly crm: CrmService,
    private readonly finance: FinanceService,
    private readonly delivery: DeliveryService,
    private readonly scopes: DataScopeService,
    private readonly permissions: PermissionService,
  ) {}
  async permit(action: string, user: string, row?: Ticket) {
    if (!(await this.permissions.hasPermission(user, 'ops:ticket:' + action)))
      throw new ForbiddenException('没有执行工单操作的权限');
    if (row)
      await this.scopes.assertCanAccess(user, 'ticket', action, {
        resourceId: row.id,
        ownerUserId: row.ownerId,
        departmentId: row.departmentId,
        teamIds: row.teamId ? [row.teamId] : [],
      });
  }
  private sub<T extends ObjectLiteral>(query: SelectQueryBuilder<T>, prefix: string) {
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
  async query(user: string, m: EntityManager = this.db.manager) {
    await this.permit('read', user);
    const q = m.getRepository(Ticket).createQueryBuilder('ticket');
    await this.scopes.applyQueryScope(user, 'ticket', 'read', q);
    const customers = this.sub(await this.crm.query('customer', user, m), 'ticket_customer_');
    q.andWhere('ticket.customerId IN (' + customers.sql + ')', customers.params);
    for (const kind of ['contact', 'contract'] as const) {
      let parent: SelectQueryBuilder<any> | undefined;
      try {
        parent =
          kind === 'contact'
            ? await this.crm.query('contact', user, m)
            : await this.finance.query('contract', user, m);
      } catch (error) {
        if (!(error instanceof ForbiddenException)) throw error;
      }
      if (parent) {
        const sub = this.sub(parent, 'ticket_' + kind + '_');
        q.andWhere(
          '(ticket.' + kind + 'Id IS NULL OR ticket.' + kind + 'Id IN (' + sub.sql + '))',
          sub.params,
        );
      } else q.andWhere('ticket.' + kind + 'Id IS NULL');
    }
    try {
      const parent = this.sub(await this.delivery.query(user, m), 'ticket_delivery_');
      q.andWhere(
        '(ticket.deliveryId IS NULL OR ticket.deliveryId IN (' + parent.sql + '))',
        parent.params,
      );
    } catch (error) {
      if (!(error instanceof ForbiddenException)) throw error;
      q.andWhere('ticket.deliveryId IS NULL');
    }
    return q;
  }
  async get(id: string, user: string, m: EntityManager = this.db.manager) {
    const row = await (
      await this.query(user, m)
    )
      .andWhere('ticket.id = :ticket_id', { ticket_id: id })
      .getOne();
    if (!row) throw new NotFoundException('工单不存在或当前不可访问');
    return row;
  }
  private filter(q: SelectQueryBuilder<Ticket>, dto: TicketQueryDto, now = new Date()) {
    if (dto.q)
      q.andWhere('(ticket.name LIKE :ticket_search OR ticket.ticketCode LIKE :ticket_search)', {
        ticket_search: '%' + dto.q.trim() + '%',
      });
    if (dto.status) q.andWhere('ticket.status = :ticket_state', { ticket_state: dto.status });
    if (dto.priority)
      q.andWhere('ticket.priority = :ticket_priority', { ticket_priority: dto.priority });
    if (dto.contractId)
      q.andWhere('ticket.contractId=:ticket_contract', { ticket_contract: dto.contractId });
    if (dto.withoutContract === 'true') q.andWhere('ticket.contractId IS NULL');
    if (dto.customerId)
      q.andWhere('ticket.customerId = :ticket_customer', { ticket_customer: dto.customerId });
    if (dto.deliveryId)
      q.andWhere('ticket.deliveryId = :ticket_delivery', { ticket_delivery: dto.deliveryId });
    if (dto.overdue === 'response')
      q.andWhere(
        "ticket.firstResponseAt IS NULL AND ticket.responseDueAt < :ticket_now AND ticket.status <> 'CLOSED'",
        { ticket_now: now },
      );
    if (dto.overdue === 'resolution')
      q.andWhere("ticket.status NOT IN ('CLOSED','RESOLVED') AND ticket.dueAt < :ticket_now", {
        ticket_now: now,
      });
    return q;
  }
  private async names(rows: Ticket[], user: string) {
    if (!rows.length) return [];
    const unique = (key: 'customerId' | 'contactId' | 'contractId' | 'deliveryId') =>
      [...new Set(rows.map((row) => row[key]).filter((id): id is string => !!id))];
    const customerIds = unique('customerId');
    const contactIds = unique('contactId');
    const contractIds = unique('contractId');
    const deliveryIds = unique('deliveryId');
    const [owners, customers, contacts, contracts, deliveries] = await Promise.all([
      this.db.getRepository(UserEntity).find({
        where: { id: In([...new Set(rows.map((row) => row.ownerId))]) },
        select: { id: true, displayName: true },
      }),
      customerIds.length
        ? this.crm
            .query('customer', user)
            .then((q) =>
              q.andWhere('record.id IN (:...ticket_customer_ids)', {
                ticket_customer_ids: customerIds,
              }).getMany(),
            )
        : Promise.resolve([]),
      contactIds.length
        ? this.crm
            .query('contact', user)
            .then((q) =>
              q.andWhere('record.id IN (:...ticket_contact_ids)', {
                ticket_contact_ids: contactIds,
              }).getMany(),
            )
        : Promise.resolve([]),
      contractIds.length
        ? this.finance
            .query('contract', user)
            .then((q) =>
              q.andWhere('record.id IN (:...ticket_contract_ids)', {
                ticket_contract_ids: contractIds,
              }).getMany(),
            )
        : Promise.resolve([]),
      deliveryIds.length
        ? this.delivery
            .query(user)
            .then((q) =>
              q.andWhere('delivery.id IN (:...ticket_delivery_ids)', {
                ticket_delivery_ids: deliveryIds,
              }).getMany(),
            )
        : Promise.resolve([]),
    ]);
    const ownerNames = new Map(owners.map((row) => [row.id, row.displayName]));
    const customerNames = new Map(customers.map((row) => [row.id, row.name]));
    const contactNames = new Map(contacts.map((row) => [row.id, row.name]));
    const contractNames = new Map(contracts.map((row) => [row.id, row.name]));
    const deliveryNames = new Map(deliveries.map((row) => [row.id, row.name]));
    return rows.map((row) => ({
      ...row,
      ownerName: ownerNames.get(row.ownerId) || '用户',
      customerName: customerNames.get(row.customerId) || '关联客户',
      contactName: row.contactId ? contactNames.get(row.contactId) || '关联联系人' : null,
      contractName: row.contractId ? contractNames.get(row.contractId) || '关联合同' : null,
      deliveryName: row.deliveryId ? deliveryNames.get(row.deliveryId) || '关联交付项目' : null,
    }));
  }
  async detail(id: string, user: string) {
    return (await this.names([await this.get(id, user)], user))[0];
  }
  async list(dto: TicketQueryDto, user: string) {
    const [rows, total] = await this.filter(await this.query(user), dto)
      .orderBy('ticket.updatedAt', 'DESC')
      .addOrderBy('ticket.id', 'ASC')
      .skip((dto.page - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount();
    return { items: await this.names(rows, user), total, page: dto.page, pageSize: dto.pageSize };
  }
  async stats(dto: TicketQueryDto, user: string) {
    return this.db.transaction('REPEATABLE READ', async (m) => {
      const q = this.filter(await this.query(user, m), dto);
      const grouped = await q
        .clone()
        .select('ticket.status', 'status')
        .addSelect('COUNT(*)', 'count')
        .groupBy('ticket.status')
        .getRawMany<{ status: string; count: string }>();
      const metrics = await q
        .clone()
        .select('COUNT(*)', 'total')
        .addSelect("COALESCE(SUM(ticket.status NOT IN ('RESOLVED','CLOSED')),0)", 'open')
        .addSelect(
          "COALESCE(SUM(ticket.firstResponseAt IS NULL AND ticket.responseDueAt < UTC_TIMESTAMP(6) AND ticket.status <> 'CLOSED'),0)",
          'responseOverdue',
        )
        .addSelect(
          "COALESCE(SUM(ticket.dueAt < UTC_TIMESTAMP(6) AND ticket.status NOT IN ('RESOLVED','CLOSED')),0)",
          'resolutionOverdue',
        )
        .addSelect('COUNT(ticket.feedbackRating)', 'feedbackCount')
        .addSelect('AVG(ticket.feedbackRating)', 'averageRating')
        .addSelect(
          'AVG(TIMESTAMPDIFF(SECOND, ticket.created_at, ticket.first_response_at))',
          'averageResponseSeconds',
        )
        .addSelect(
          'AVG(TIMESTAMPDIFF(SECOND, ticket.created_at, ticket.resolved_at))',
          'averageResolutionSeconds',
        )
        .getRawOne();
      return {
        metrics,
        byStatus: grouped,
        scopeNote:
          '当前筛选和授权范围内的全部工单；评价为人工录入的客户反馈，等待状态不会自动暂停处理时限。',
      };
    });
  }
  private async owner(id: string, m: EntityManager) {
    const user = await m.getRepository(UserEntity).findOneBy({ id, status: 'ACTIVE' });
    if (!user) throw new BadRequestException('接收人不存在或已停用');
    if (
      user.primaryDepartmentId &&
      !(await m
        .getRepository(DepartmentEntity)
        .findOneBy({ id: user.primaryDepartmentId, status: 'ACTIVE' }))
    )
      throw new BadRequestException('接收人的部门已停用');
    return { ownerId: id, departmentId: user.primaryDepartmentId, teamId: null };
  }
  private async links(
    row: Pick<Ticket, 'customerId' | 'contactId' | 'contractId' | 'deliveryId'>,
    user: string,
  ) {
    await this.crm.get('customer', row.customerId, user);
    if (row.deliveryId) {
      const project = await this.delivery.get(row.deliveryId, user);
      if (!row.contractId || project.contractId !== row.contractId)
        throw new BadRequestException('交付项目必须与工单合同一致');
    }
    if (row.contactId) {
      const contact = await this.crm.get('contact', row.contactId, user);
      if (contact.customerId !== row.customerId)
        throw new BadRequestException('联系人不属于工单客户');
    }
    if (row.contractId) {
      const contract = await this.finance.get('contract', row.contractId, user);
      if (contract.customerId !== row.customerId)
        throw new BadRequestException('合同不属于工单客户');
      if (contract.status === 'VOID') throw new ConflictException('不能关联已作废合同');
    }
  }
  private dates(row: Pick<Ticket, 'responseDueAt' | 'dueAt'>, future = false) {
    if (
      !Number.isFinite(row.dueAt.getTime()) ||
      !Number.isFinite(row.responseDueAt.getTime()) ||
      row.responseDueAt > row.dueAt
    )
      throw new BadRequestException('请填写有效时限，受理截止不能晚于处理截止');
    if (future && row.responseDueAt.getTime() <= Date.now())
      throw new BadRequestException('新的受理及处理时限必须在未来');
  }
  private text(value: string) {
    if (!value?.trim() || value.trim().length < 2)
      throw new BadRequestException('请填写至少两个字符的处理说明');
    return value.trim();
  }
  async record(
    m: EntityManager,
    row: Ticket,
    user: string,
    kind: string,
    content: string,
    metadata: Record<string, unknown> = {},
  ) {
    await m.getRepository(RecordEntity).save(
      Object.assign(new RecordEntity(), {
        ticketId: row.id,
        actorId: user,
        kind,
        content: this.text(content),
        version: row.version,
        metadata,
      }),
    );
    await m.getRepository(OperationLogEntity).save(
      Object.assign(new OperationLogEntity(), {
        userId: user,
        action: 'ticket.' + kind.toLowerCase(),
        resourceType: 'ticket',
        resourceId: row.id,
        result: 'SUCCESS',
        summary: '服务工单操作',
        metadata: { kind, version: row.version, ...metadata },
      }),
    );
    for (const recipient of new Set([row.ownerId, row.createdBy]))
      if (recipient !== user)
        await notify(m, {
          recipientId: recipient,
          eventKey: `ticket:${row.id}:${row.version}`,
          kind: 'TICKET_CHANGED',
          title: '相关服务工单有新进展',
          resourceCode: 'ticket',
          resourceId: row.id,
        });
  }
  async create(dto: CreateTicketDto, user: string) {
    return this.db.transaction(async (m) => {
      await this.permit('create', user);
      const row = Object.assign(
        new Ticket(),
        {
          id: randomUUID(),
          ticketCode: 'TKT-' + randomUUID().replaceAll('-', ''),
          name: dto.name.trim(),
          description: this.text(dto.description),
          customerId: dto.customerId,
          contactId: dto.contactId || null,
          contractId: dto.contractId || null,
          deliveryId: dto.deliveryId || null,
          priority: dto.priority || 'MEDIUM',
          responseDueAt: new Date(dto.responseDueAt),
          dueAt: new Date(dto.dueAt),
          createdBy: user,
          status: 'NEW',
          version: 1,
        },
        await this.owner(user, m),
      );
      this.dates(row, true);
      await this.links(row, user);
      await this.permit('create', user, row);
      await this.permit('read', user, row);
      await m.getRepository(Ticket).save(row);
      await this.record(m, row, user, 'CREATED', '创建服务工单', {
        customerId: row.customerId,
        contactId: row.contactId,
        contractId: row.contractId,
      });
      return row;
    });
  }
  async lock(
    m: EntityManager,
    id: string,
    user: string,
    action: string,
    expectedVersion: number,
    editable = false,
  ) {
    await this.get(id, user, m);
    const row = await m
      .getRepository(Ticket)
      .findOneOrFail({ where: { id }, lock: { mode: 'pessimistic_write' } });
    await this.permit('read', user, row);
    await this.permit(action, user, row);
    await this.links(row, user);
    if (row.version !== expectedVersion) throw new ConflictException('工单已被更新，请刷新后确认');
    if (editable && !EDITABLE.includes(row.status))
      throw new ConflictException('已解决或关闭工单不能编辑，请先重新处理');
    return row;
  }
  async lockAssociation(m: EntityManager, id: string, user: string, action = 'read') {
    await this.get(id, user, m);
    const row = await m
      .getRepository(Ticket)
      .findOneOrFail({ where: { id }, lock: { mode: 'pessimistic_write' } });
    await this.get(id, user, m);
    await this.permit(action, user, row);
    return row;
  }
  async update(id: string, dto: UpdateTicketDto, user: string) {
    const result = await this.db.transaction(async (m) => {
      const row = await this.lock(m, id, user, 'update', dto.expectedVersion, true);
      const before = {
        customerId: row.customerId,
        contractId: row.contractId,
        deliveryId: row.deliveryId,
      };
      const parentChange = ['contractId', 'deliveryId'].some(
        (key) =>
          Object.hasOwn(dto, key) && (dto as any)[key] !== row[key as 'contractId' | 'deliveryId'],
      );
      if (parentChange) {
        const references = await m
          .getRepository(SuccessPlanEntity)
          .createQueryBuilder('p')
          .withDeleted()
          .where('p.ticketId=:ticket', { ticket: id })
          .orderBy('p.id', 'ASC')
          .setLock('pessimistic_write')
          .getMany();
        if (references.length)
          throw new ConflictException(
            '工单已被客户成功计划引用，父合同和交付关系已冻结；请使用计划关联修复入口处理异常',
          );
      }
      const changed: string[] = [];
      for (const key of [
        'name',
        'description',
        'priority',
        'contactId',
        'contractId',
        'deliveryId',
      ] as const)
        if (dto[key] !== undefined) {
          if (dto[key] === null && !['contactId', 'contractId', 'deliveryId'].includes(key))
            throw new BadRequestException('必填字段不能为空');
          (row as any)[key] = dto[key];
          changed.push(key);
        }
      for (const key of ['dueAt', 'responseDueAt'] as const)
        if (dto[key] !== undefined) {
          if (!dto[key]) throw new BadRequestException('时限不能为空');
          row[key] = new Date(dto[key]!);
          if (row[key].getTime() <= Date.now())
            throw new BadRequestException('调整后的时限必须在未来');
          changed.push(key);
        }
      if (!changed.length) throw new BadRequestException('没有需要更新的工单字段');
      row.name = this.text(row.name);
      row.description = this.text(row.description);
      this.dates(row);
      await this.links(row, user);
      row.version++;
      await m.getRepository(Ticket).save(row);
      await this.record(m, row, user, 'EDITED', dto.reason, {
        changedFields: changed,
        before,
        after: {
          customerId: row.customerId,
          contractId: row.contractId,
          deliveryId: row.deliveryId,
        },
        responseDueAt: row.responseDueAt.toISOString(),
        dueAt: row.dueAt.toISOString(),
      });
      return row;
    });
    await this.jitwordSessions.revokeForBusiness('ticket', id, 'BUSINESS_ASSOCIATION_CHANGED');
    return result;
  }
  private async eligible(row: Ticket, user: string, m: EntityManager) {
    if (
      !(await this.permissions.hasAllPermissions(user, [
        'ops:ticket:read',
        'ops:ticket:update',
        'ops:ticket:accept',
      ]))
    )
      throw new ForbiddenException('接收人没有工单受理权限');
    const own = await this.owner(user, m);
    await this.links(row, user);
    await this.permit('read', user, Object.assign(new Ticket(), row, own));
    await this.permit('accept', user, Object.assign(new Ticket(), row, own));
    await this.permit('update', user, Object.assign(new Ticket(), row, own));
    return own;
  }
  async assignees(id: string, user: string, dto = new DeliveryAssigneesDto()) {
    const row = await this.get(id, user);
    await this.permit('assign', user, row);
    return this.assigneeQuery.list('ticket', row, user, dto);
  }
  async assign(id: string, dto: AssignTicketDto, user: string) {
    const result = await this.db.transaction(async (m) => {
      const row = await this.lock(m, id, user, 'assign', dto.expectedVersion, true);
      const own = await this.eligible(row, dto.ownerId, m);
      const previousOwner = row.ownerId;
      if (row.status !== 'NEW' && row.ownerId === dto.ownerId)
        throw new ConflictException('当前负责人无需重复分配');
      Object.assign(row, own, { status: 'ASSIGNED', acceptedAt: null });
      row.version++;
      await m.getRepository(Ticket).save(row);
      await this.record(m, row, user, 'ASSIGNED', dto.reason, {
        previousOwnerId: previousOwner,
        ownerId: row.ownerId,
      });
      return { id: row.id, status: row.status, version: row.version };
    });
    await this.jitwordSessions.revokeForBusiness('ticket', id, 'BUSINESS_STATE_OR_SCOPE_CHANGED');
    return result;
  }
  async accept(id: string, dto: TicketReasonDto, user: string) {
    return this.db.transaction(async (m) => {
      const row = await this.lock(m, id, user, 'accept', dto.expectedVersion);
      if (row.ownerId !== user) throw new ForbiddenException('只有当前负责人可以受理');
      if (!['NEW', 'ASSIGNED'].includes(row.status))
        throw new ConflictException('当前工单不能重复受理');
      row.acceptedAt = new Date();
      row.firstResponseAt = row.firstResponseAt || row.acceptedAt;
      row.status = 'IN_PROGRESS';
      row.version++;
      await m.getRepository(Ticket).save(row);
      await this.record(m, row, user, 'ACCEPTED', dto.reason);
      return row;
    });
  }
  async state(id: string, dto: TicketStateDto, user: string) {
    const result = await this.db.transaction(async (m) => {
      const row = await this.lock(m, id, user, 'update', dto.expectedVersion);
      if (row.ownerId !== user) throw new ForbiddenException('只有当前受理人可以推进处理状态');
      if (!NEXT[row.status]?.includes(dto.status))
        throw new ConflictException('不允许此工单状态流转');
      const previous = row.status;
      row.status = dto.status;
      row.version++;
      if (dto.status === 'RESOLVED') {
        row.resolution = this.text(dto.reason);
        row.resolvedAt = new Date();
      } else if (previous === 'RESOLVED') {
        row.resolvedAt = null;
        row.resolution = null;
      }
      await m.getRepository(Ticket).save(row);
      await this.record(m, row, user, 'STATE_CHANGED', dto.reason, {
        previous,
        status: row.status,
      });
      return row;
    });
    await this.jitwordSessions.revokeForBusiness('ticket', id, 'BUSINESS_STATE_OR_SCOPE_CHANGED');
    return result;
  }
  async note(id: string, dto: TicketReasonDto, user: string) {
    return this.db.transaction(async (m) => {
      const row = await this.lock(m, id, user, 'update', dto.expectedVersion, true);
      row.version++;
      await m.getRepository(Ticket).save(row);
      await this.record(m, row, user, 'NOTE', dto.reason);
      return row;
    });
  }
  async close(id: string, dto: CloseTicketDto, user: string) {
    const result = await this.db.transaction(async (m) => {
      const row = await this.lock(m, id, user, 'close', dto.expectedVersion);
      if (dto.confirmed !== true || row.status !== 'RESOLVED' || !row.resolution)
        throw new ConflictException('请核对解决记录并明确确认关闭');
      row.status = 'CLOSED';
      row.closedAt = new Date();
      row.version++;
      await m.getRepository(Ticket).save(row);
      await this.record(m, row, user, 'CLOSED', dto.reason, { confirmed: true });
      return row;
    });
    await this.jitwordSessions.revokeForBusiness('ticket', id, 'BUSINESS_STATE_OR_SCOPE_CHANGED');
    return result;
  }
  async feedback(id: string, dto: TicketFeedbackDto, user: string) {
    return this.db.transaction(async (m) => {
      const row = await this.lock(m, id, user, 'feedback', dto.expectedVersion);
      if (dto.confirmed !== true || row.status !== 'CLOSED')
        throw new ConflictException('关闭后才可登记已核对的客户评价');
      if (row.feedbackAt) throw new ConflictException('客户评价已登记，不能覆盖原始记录');
      Object.assign(row, {
        feedbackRating: dto.rating,
        feedbackComment: dto.comment?.trim() || null,
        feedbackReference: this.text(dto.reference),
        feedbackBy: user,
        feedbackAt: new Date(),
      });
      row.version++;
      await m.getRepository(Ticket).save(row);
      await this.record(m, row, user, 'FEEDBACK', '人工登记客户评价', {
        rating: dto.rating,
        reference: row.feedbackReference,
        source: 'MANUAL_RECORDED',
      });
      return row;
    });
  }
  async records(id: string, user: string, page: number, pageSize: number) {
    await this.get(id, user);
    const [items, total] = await this.db.getRepository(RecordEntity).findAndCount({
      where: { ticketId: id },
      order: { version: 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    const actors = items.length
      ? await this.db.getRepository(UserEntity).find({
          where: { id: In([...new Set(items.map((row) => row.actorId))]) },
          select: { id: true, displayName: true },
        })
      : [];
    const names = new Map(actors.map((row) => [row.id, row.displayName]));
    return {
      items: items.map((row) => ({ ...row, actorName: names.get(row.actorId) || '用户' })),
      total,
      page,
      pageSize,
    };
  }
  async scanDeadlines(now = new Date()) {
    let count = 0;
    for (const field of ['responseDueAt', 'dueAt'] as const) {
      const column = field === 'dueAt' ? 'due_at' : 'response_due_at';
      const kind = field === 'dueAt' ? 'TICKET_OVERDUE' : 'TICKET_RESPONSE_OVERDUE';
      const q = this.db
        .getRepository(Ticket)
        .createQueryBuilder('ticket')
        .where("ticket.status NOT IN ('CLOSED','RESOLVED')")
        .andWhere('ticket.' + field + ' <= :now', { now });
      if (field === 'responseDueAt') q.andWhere('ticket.firstResponseAt IS NULL');
      q.andWhere(
        "NOT EXISTS(SELECT 1 FROM sys_notification n WHERE n.recipient_id=ticket.owner_id AND n.event_key=CONCAT(:kind,':',ticket.id,':',DATE_FORMAT(ticket." +
          column +
          ",'%Y%m%d%H%i%s%f')))",
        { kind },
      );
      for (const row of await q
        .orderBy('ticket.' + field, 'ASC')
        .take(100)
        .getMany()) {
        try {
          await this.get(row.id, row.ownerId);
        } catch (error) {
          if (error instanceof ForbiddenException || error instanceof NotFoundException) continue;
          throw error;
        }
        const suffix = row[field].toISOString().replace(/\D/g, '') + '000';
        if (
          await notify(this.db.manager, {
            recipientId: row.ownerId,
            eventKey: kind + ':' + row.id + ':' + suffix,
            kind,
            title: field === 'dueAt' ? '服务工单处理已超时' : '服务工单尚未受理且已超时',
            resourceCode: 'ticket',
            resourceId: row.id,
          })
        )
          count++;
      }
    }
    return count;
  }
}
