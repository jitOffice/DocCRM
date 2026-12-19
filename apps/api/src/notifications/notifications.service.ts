import { CRM_ENTITIES } from '../crm/entities';
import { ApprovalsService } from '../approvals/approvals.service';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In, IsNull, type ObjectLiteral, type SelectQueryBuilder } from 'typeorm';
import { CrmService } from '../crm/crm.service';
import { FinanceService } from '../finance/finance.service';
import { DeliveryService } from '../operations/delivery.service';
import { TicketService } from '../operations/ticket.service';
import { SuccessPlanService } from '../operations/success-plan.service';
import { SuccessPlanEntity } from '../operations/success-plan.entity';
import { ServiceTicketEntity } from '../operations/ticket.entity';
import { DeliveryProjectEntity } from '../operations/delivery.entity';
import { PermissionService } from '../rbac/permission.service';
import { TaskEntity } from '../crm/entities/task.entity';
import { LeadEntity } from '../crm/entities/lead.entity';
import { ContractEntity } from '../finance/entities/contract.entity';
import { NotificationEntity } from './notification.entity';
import { notify } from './writer';
@Injectable()
export class NotificationsService {
  constructor(
    private readonly db: DataSource,
    private readonly crm: CrmService,
    private readonly finance: FinanceService,
    private readonly delivery: DeliveryService,
    private readonly tickets: TicketService,
    private readonly success: SuccessPlanService,
    private readonly permissions: PermissionService,
    private readonly approvals: ApprovalsService,
  ) {}
  private sub<T extends ObjectLiteral>(q: SelectQueryBuilder<T>, prefix: string) {
    let sql = q.select(q.alias + '.id').getQuery();
    const params: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(q.getParameters()).sort(
      (a, b) => b[0].length - a[0].length,
    )) {
      sql = sql
        .replaceAll(':...' + key, ':...' + prefix + key)
        .replace(new RegExp(':' + key + '\\b', 'g'), ':' + prefix + key);
      params[prefix + key] = value;
    }
    return { sql, params };
  }
  private async query(user: string) {
    const q = this.db
      .getRepository(NotificationEntity)
      .createQueryBuilder('notice')
      .where('notice.recipientId=:recipient', { recipient: user });
    const clauses = ['notice.resourceCode IS NULL'];
    if (await this.permissions.hasAllPermissions(user, ['ops:success:read', 'crm:customer:read'])) {
      try {
        const sub = this.sub(await this.success.query(user), 'notice_success_');
        clauses.push("(notice.resourceCode='success' AND notice.resourceId IN (" + sub.sql + '))');
        q.setParameters(sub.params);
      } catch (error) {
        if (!(error instanceof ForbiddenException)) throw error;
      }
    }
    if (await this.permissions.hasAllPermissions(user, ['ops:ticket:read', 'crm:customer:read'])) {
      try {
        const sub = this.sub(await this.tickets.query(user), 'notice_ticket_');
        clauses.push("(notice.resourceCode='ticket' AND notice.resourceId IN (" + sub.sql + '))');
        q.setParameters(sub.params);
      } catch (error) {
        if (!(error instanceof ForbiddenException)) throw error;
      }
    }
    if (
      await this.permissions.hasAllPermissions(user, [
        'ops:delivery:read',
        'crm:contract:read',
        'crm:customer:read',
      ])
    ) {
      const sub = this.sub(await this.delivery.query(user), 'notice_delivery_');
      clauses.push("(notice.resourceCode='delivery' AND notice.resourceId IN (" + sub.sql + '))');
      q.setParameters(sub.params);
    }
    if (await this.permissions.hasPermission(user, 'approval:detail:read')) {
      const sub = this.sub(await this.approvals.accessQuery(user), 'notice_approval_');
      clauses.push("(notice.resourceCode='approval' AND notice.resourceId IN (" + sub.sql + '))');
      q.setParameters(sub.params);
    }
    for (const kind of ['customer', 'lead', 'opportunity', 'task', 'contract'] as const) {
      if (!(await this.permissions.hasPermission(user, 'crm:' + kind + ':read'))) continue;
      const sub = this.sub(
        kind === 'contract'
          ? await this.finance.query(kind, user)
          : await this.crm.query(kind, user),
        'notice_' + kind + '_',
      );
      clauses.push(
        '(notice.resourceCode = :kind_' + kind + ' AND notice.resourceId IN (' + sub.sql + '))',
      );
      q.setParameters({ ...sub.params, ['kind_' + kind]: kind });
    }
    return q.andWhere('(' + clauses.join(' OR ') + ')');
  }
  async list(user: string, page: number, pageSize: number) {
    const q = await this.query(user);
    const [items, total] = await q
      .orderBy('notice.createdAt', 'DESC')
      .addOrderBy('notice.id', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();
    const unread = await (await this.query(user)).andWhere('notice.readAt IS NULL').getCount();
    const names = new Map<string, string>();
    const successIds = items
      .filter((n) => n.resourceCode === 'success' && n.resourceId)
      .map((n) => n.resourceId!);
    if (successIds.length)
      for (const row of await this.db
        .getRepository(SuccessPlanEntity)
        .find({ where: { id: In(successIds) }, select: { id: true, name: true } }))
        names.set(row.id, row.name);
    const ticketIds = items
      .filter((n) => n.resourceCode === 'ticket' && n.resourceId)
      .map((n) => n.resourceId!);
    if (ticketIds.length)
      for (const row of await this.db
        .getRepository(ServiceTicketEntity)
        .find({ where: { id: In(ticketIds) }, select: { id: true, name: true } }))
        names.set(row.id, row.name);
    const deliveryIds = items
      .filter((n) => n.resourceCode === 'delivery' && n.resourceId)
      .map((n) => n.resourceId!);
    if (deliveryIds.length)
      for (const row of await this.db
        .getRepository(DeliveryProjectEntity)
        .find({ where: { id: In(deliveryIds) }, select: { id: true, name: true } }))
        names.set(row.id, row.name);
    for (const kind of ['customer', 'lead', 'opportunity', 'task', 'contract'] as const) {
      const ids = items
        .filter((n) => n.resourceCode === kind && n.resourceId)
        .map((n) => n.resourceId!);
      if (!ids.length) continue;
      const source = kind === 'contract' ? ContractEntity : CRM_ENTITIES[kind];
      for (const record of await this.db
        .getRepository<{ id: string; name: string }>(source)
        .find({ where: { id: In(ids) }, select: { id: true, name: true } }))
        names.set(record.id, record.name);
    }
    return {
      items: items.map((n) => ({
        id: n.id,
        kind: n.kind,
        title: n.title,
        resourceCode: n.resourceCode,
        resourceId: n.resourceId,
        resourceName: n.resourceId ? (names.get(n.resourceId) ?? null) : null,
        readAt: n.readAt,
        createdAt: n.createdAt,
      })),
      total,
      unread,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    };
  }
  async markRead(user: string, ids: string[]) {
    const rows = await (
      await this.query(user)
    )
      .andWhere('notice.id IN (:...ids)', { ids })
      .getMany();
    if (rows.length !== ids.length) throw new NotFoundException('消息不存在或当前无权查看');
    await this.db
      .getRepository(NotificationEntity)
      .update({ id: In(ids), recipientId: user, readAt: IsNull() }, { readAt: new Date() });
    return { count: rows.length };
  }
  async markAllRead(user: string) {
    const ids = (
      await (await this.query(user)).select('notice.id').andWhere('notice.readAt IS NULL').getMany()
    ).map((row) => row.id);
    const readAt = new Date();
    let count = 0;
    if (ids.length) {
      await this.db.transaction(async (manager) => {
        const repository = manager.getRepository(NotificationEntity);
        for (let offset = 0; offset < ids.length; offset += 500) {
          const result = await repository.update(
            {
              id: In(ids.slice(offset, offset + 500)),
              recipientId: user,
              readAt: IsNull(),
            },
            { readAt },
          );
          count += result.affected ?? 0;
        }
      });
    }
    const unread = await (await this.query(user)).andWhere('notice.readAt IS NULL').getCount();
    return { count, unread };
  }
  async scan(now = new Date()) {
    let count = await this.approvals.reconcileNotifications();
    count += await this.tickets.scanDeadlines(now);
    count += await this.success.scan(now);
    const date = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(now.getTime() + 86400000));
    const projects = await this.db
      .getRepository(DeliveryProjectEntity)
      .createQueryBuilder('p')
      .where("p.status IN ('PLANNED','ACTIVE','BLOCKED') AND p.dueDate <= :due", { due: date })
      .orderBy('p.dueDate', 'ASC')
      .take(500)
      .getMany();
    for (const project of projects) {
      try {
        await this.delivery.get(project.id, project.ownerId);
      } catch {
        continue;
      }
      if (
        await notify(this.db.manager, {
          recipientId: project.ownerId,
          eventKey: `delivery_due:${project.id}:${project.dueDate}`,
          kind: 'DELIVERY_DUE',
          title: '负责的交付项目即将到期或已逾期',
          resourceCode: 'delivery',
          resourceId: project.id,
        })
      )
        count++;
    }
    const until = new Date(now.getTime() + 86400000);
    for (const spec of [
      {
        kind: 'task',
        entity: TaskEntity,
        field: 'dueAt',
        state: 'record.status IN (:...states)',
        states: ['TODO', 'IN_PROGRESS'],
      },
      {
        kind: 'lead',
        entity: LeadEntity,
        field: 'nextFollowUpAt',
        state: 'record.status IN (:...states)',
        states: ['NEW', 'ASSIGNED', 'FOLLOWING', 'QUALIFIED'],
      },
    ] as const) {
      for (const overdue of [true, false]) {
        const type =
          spec.kind === 'task'
            ? overdue
              ? 'TASK_OVERDUE'
              : 'TASK_DUE'
            : overdue
              ? 'FOLLOW_UP_OVERDUE'
              : 'FOLLOW_UP_DUE';
        const key =
          "CONCAT('" +
          type +
          ":',record.id,':',DATE_FORMAT(record." +
          spec.field +
          ",'%Y%m%d%H%i%s%f'))";
        const q = this.db
          .getRepository<TaskEntity | LeadEntity>(spec.entity)
          .createQueryBuilder('record')
          .where(spec.state, { states: spec.states })
          .andWhere('record.' + spec.field + (overdue ? ' <= :now' : ' > :now'), { now });
        if (!overdue) q.andWhere('record.' + spec.field + ' <= :until', { until });
        q.andWhere(
          'NOT EXISTS (SELECT 1 FROM sys_notification existing WHERE existing.recipient_id=record.owner_id AND existing.event_key=' +
            key +
            ')',
        );
        for (const row of await q
          .orderBy('record.' + spec.field, 'ASC')
          .take(100)
          .getMany()) {
          const due = 'dueAt' in row ? row.dueAt : row.nextFollowUpAt;
          if (!due) continue;
          const suffix = due.toISOString().replace(/\D/g, '') + '000';
          if (
            await notify(this.db.manager, {
              recipientId: row.ownerId,
              eventKey: type + ':' + row.id + ':' + suffix,
              kind: type,
              title:
                spec.kind === 'task'
                  ? overdue
                    ? '任务已到期，请安排处理'
                    : '任务将在 24 小时内到期'
                  : overdue
                    ? '线索跟进时间已到，请安排跟进'
                    : '线索将在 24 小时内需要跟进',
              resourceCode: spec.kind,
              resourceId: row.id,
            })
          )
            count++;
        }
      }
    }
    const deadline = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(now.getTime() + 7 * 86400000));
    const contracts = await this.db
      .getRepository(ContractEntity)
      .createQueryBuilder('record')
      .where('record.status=:status', { status: 'SIGNED' })
      .andWhere('record.expiryDate <= :deadline', { deadline })
      .andWhere(
        "NOT EXISTS (SELECT 1 FROM sys_notification existing WHERE existing.recipient_id=record.owner_id AND existing.event_key=CONCAT('CONTRACT_EXPIRY:',record.id,':',record.expiry_date))",
      )
      .orderBy('record.expiryDate', 'ASC')
      .take(100)
      .getMany();
    for (const row of contracts)
      if (
        await notify(this.db.manager, {
          recipientId: row.ownerId,
          eventKey: 'CONTRACT_EXPIRY:' + row.id + ':' + row.expiryDate,
          kind: 'CONTRACT_EXPIRY',
          title: '合同已到期或将在 7 天内到期，请安排核查',
          resourceCode: 'contract',
          resourceId: row.id,
        })
      )
        count++;
    return { created: count };
  }
}
