import { UserEntity } from '../database/entities/user.entity';
import { In } from 'typeorm';
import { LifecycleQueryDto } from './closeout.dto';
import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { DataSource, EntityManager, SelectQueryBuilder, ObjectLiteral } from 'typeorm';
import { CrmService } from '../crm/crm.service';
import { FinanceService } from '../finance/finance.service';
import { DeliveryService } from '../operations/delivery.service';
import { TicketService } from '../operations/ticket.service';
import { SuccessPlanService } from '../operations/success-plan.service';
import { OperationLogEntity } from '../database/entities/operation-log.entity';
import { OVERVIEW_KINDS, OverviewQueryDto } from './closeout.dto';
const dateField = (kind: string) =>
  kind === 'contract' ? 'signDate' : kind === 'receipt' ? 'receivedAt' : 'createdAt';
const stateField = (kind: string) =>
  kind === 'opportunity' ? 'stage' : kind === 'customer' ? 'status' : 'status';
@Injectable()
export class CloseoutService {
  constructor(
    private readonly db: DataSource,
    private readonly crm: CrmService,
    private readonly finance: FinanceService,
    private readonly delivery: DeliveryService,
    private readonly tickets: TicketService,
    private readonly success: SuccessPlanService,
  ) {}
  async query(
    kind: string,
    user: string,
    m: EntityManager = this.db.manager,
  ): Promise<SelectQueryBuilder<any>> {
    switch (kind) {
      case 'customer':
      case 'lead':
      case 'opportunity':
      case 'contact':
      case 'task':
      case 'activity':
        return this.crm.query(kind, user, m);
      case 'quote':
      case 'contract':
      case 'payment':
      case 'receipt':
        return this.finance.query(kind, user, m);
      case 'delivery':
        return this.delivery.query(user, m);
      case 'ticket':
        return this.tickets.query(user, m);
      case 'success':
        return this.success.query(user, m);
      default:
        throw new BadRequestException('不支持的业务类型');
    }
  }
  private sub<T extends ObjectLiteral>(q: SelectQueryBuilder<T>, prefix: string) {
    let sql = q.select(q.alias + '.id').getQuery();
    const params: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(q.getParameters()).sort(
      (a, b) => b[0].length - a[0].length,
    )) {
      sql = sql
        .replaceAll(':...' + k, ':...' + prefix + k)
        .replace(new RegExp(':' + k + '\\b', 'g'), ':' + prefix + k);
      params[prefix + k] = v;
    }
    return { sql, params };
  }
  private period(dto: OverviewQueryDto) {
    const now = new Date();
    const businessToday = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    const start = dto.start ?? businessToday.slice(0, 7) + '-01';
    const end = dto.end ?? businessToday;
    const from = new Date(start + 'T00:00:00+08:00'),
      to = new Date(end + 'T00:00:00+08:00');
    to.setTime(to.getTime() + 86400000);
    if (
      !Number.isFinite(from.getTime()) ||
      !Number.isFinite(to.getTime()) ||
      from >= to ||
      to.getTime() - from.getTime() > 366 * 86400000
    )
      throw new BadRequestException('请选择不超过一年的有效时间范围');
    return {
      from,
      to,
      previousFrom: new Date(from.getTime() - (to.getTime() - from.getTime())),
      previousTo: from,
    };
  }
  private filter(q: SelectQueryBuilder<any>, dto: OverviewQueryDto) {
    for (const field of ['departmentId', 'ownerId'] as const)
      if (dto[field])
        q.andWhere(q.alias + '.' + field + ' = :overview_' + field, {
          ['overview_' + field]: dto[field],
        });
    return q;
  }
  private async customer(
    q: SelectQueryBuilder<any>,
    kind: string,
    customerId: string,
    user: string,
    m: EntityManager,
  ) {
    await this.crm.get('customer', customerId, user);
    if (kind === 'customer')
      q.andWhere(q.alias + '.id=:l2c_customer', { l2c_customer: customerId });
    else if (kind === 'lead')
      q.andWhere(q.alias + '.convertedCustomerId=:l2c_customer', { l2c_customer: customerId });
    else if (kind === 'activity') {
      const clauses = [q.alias + '.customerId=:l2c_customer'];
      q.setParameter('l2c_customer', customerId);
      for (const parentKind of ['opportunity', 'lead'] as const) {
        try {
          const parent = await this.crm.query(parentKind, user, m);
          parent.andWhere(
            parent.alias +
              '.' +
              (parentKind === 'lead' ? 'convertedCustomerId' : 'customerId') +
              ' = :activity_customer',
            { activity_customer: customerId },
          );
          const sub = this.sub(parent, 'activity_' + parentKind + '_');
          q.setParameters(sub.params);
          clauses.push(
            q.alias +
              '.' +
              (parentKind === 'lead' ? 'leadId' : 'opportunityId') +
              ' IN (' +
              sub.sql +
              ')',
          );
        } catch (error) {
          if (!(error instanceof ForbiddenException)) throw error;
        }
      }
      q.andWhere('(' + clauses.join(' OR ') + ')');
    } else if (['delivery', 'payment', 'receipt'].includes(kind)) {
      const parent = await this.finance.query('contract', user, m);
      parent.andWhere('record.customerId=:l2c_customer', { l2c_customer: customerId });
      const sub = this.sub(parent, 'l2c_parent_');
      q.andWhere(q.alias + '.contractId IN (' + sub.sql + ')', sub.params);
    } else q.andWhere(q.alias + '.customerId=:l2c_customer', { l2c_customer: customerId });
    return q;
  }
  private metricBase(q: SelectQueryBuilder<any>, kind: string) {
    if (kind === 'contract') q.andWhere(q.alias + ".status IN ('SIGNED','COMPLETED')");
    if (kind === 'receipt') q.andWhere(q.alias + '.reversedAt IS NULL');
    if (kind === 'payment') q.andWhere(q.alias + ".status <> 'CANCELLED'");
    return q;
  }
  async records(kind: string, dto: OverviewQueryDto, user: string, historical = false) {
    return this.db.transaction('REPEATABLE READ', async (m) => {
      const q = this.filter(await this.query(kind, user, m), dto);
      if (dto.customerId) await this.customer(q, kind, dto.customerId, user, m);
      if (!historical) {
        const { from, to } = this.period(dto);
        q.andWhere(
          q.alias +
            '.' +
            dateField(kind) +
            ' >= :overview_from AND ' +
            q.alias +
            '.' +
            dateField(kind) +
            ' < :overview_to',
          { overview_from: from, overview_to: to },
        );
        this.metricBase(q, kind);
      }
      const [items, total] = await q
        .orderBy(q.alias + '.createdAt', 'DESC')
        .addOrderBy(q.alias + '.id', 'ASC')
        .skip((dto.page - 1) * dto.pageSize)
        .take(dto.pageSize)
        .getManyAndCount();
      return { items, total, page: dto.page, pageSize: dto.pageSize };
    });
  }
  async overview(dto: OverviewQueryDto, user: string) {
    const period = this.period(dto);
    return this.db.transaction('REPEATABLE READ', async (m) => {
      const sections: Record<string, unknown> = {};
      for (const kind of OVERVIEW_KINDS) {
        if (dto.businessType && dto.businessType !== kind) continue;
        let base: SelectQueryBuilder<any>;
        try {
          base = this.filter(await this.query(kind, user, m), dto);
        } catch (error) {
          if (error instanceof ForbiddenException) {
            sections[kind] = { authorized: false };
            continue;
          }
          throw error;
        }
        const totalVisible = await base.clone().getCount();
        this.metricBase(base, kind);
        const cohort = (from: Date, to: Date) =>
          base
            .clone()
            .andWhere(
              base.alias +
                '.' +
                dateField(kind) +
                ' >= :overview_from AND ' +
                base.alias +
                '.' +
                dateField(kind) +
                ' < :overview_to',
              { overview_from: from, overview_to: to },
            );
        const metric = async (q: SelectQueryBuilder<any>) => {
          const count = await q.clone().getCount();
          const result: Record<string, unknown> = { count };
          if (kind !== 'receipt') {
            const field = stateField(kind);
            result.states = await q
              .clone()
              .select(q.alias + '.' + field, 'state')
              .addSelect('COUNT(*)', 'count')
              .groupBy(q.alias + '.' + field)
              .getRawMany();
          }
          const amountField =
            kind === 'quote'
              ? 'totalAmount'
              : kind === 'success'
                ? 'expectedAmount'
                : ['opportunity', 'contract', 'receipt', 'payment'].includes(kind)
                  ? 'amount'
                  : null;
          if (amountField)
            result.amounts = await q
              .clone()
              .select(q.alias + '.currency', 'currency')
              .addSelect('COALESCE(SUM(' + q.alias + '.' + amountField + '),0)', 'amount')
              .groupBy(q.alias + '.currency')
              .getRawMany();
          if (kind === 'opportunity')
            result.funnel = await q
              .clone()
              .select(q.alias + '.stage', 'stage')
              .addSelect(q.alias + '.currency', 'currency')
              .addSelect('COUNT(*)', 'count')
              .addSelect('SUM(' + q.alias + '.amount)', 'amount')
              .groupBy(q.alias + '.stage')
              .addGroupBy(q.alias + '.currency')
              .getRawMany();
          if (kind === 'payment')
            result.balances = await q
              .clone()
              .andWhere(q.alias + ".status <>'CANCELLED'")
              .select(q.alias + '.currency', 'currency')
              .addSelect(
                'SUM(' + q.alias + '.amount - ' + q.alias + '.received_amount)',
                'outstanding',
              )
              .addSelect(
                'SUM(CASE WHEN ' +
                  q.alias +
                  ".due_date < DATE(CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00')) THEN " +
                  q.alias +
                  '.amount - ' +
                  q.alias +
                  '.received_amount ELSE 0 END)',
                'overdue',
              )
              .groupBy(q.alias + '.currency')
              .getRawMany();
          if (kind === 'delivery') {
            const active = await q
              .clone()
              .andWhere(q.alias + ".status <>'CANCELLED'")
              .getCount();
            const accepted = await q
              .clone()
              .andWhere(q.alias + ".status = 'ACCEPTED'")
              .getCount();
            result.completionRate = active ? Math.round((accepted * 10000) / active) / 100 : null;
            const sub = this.sub(q.clone(), 'milestone_scope_');
            result.milestones = await m
              .createQueryBuilder()
              .select('ms.status', 'status')
              .addSelect('COUNT(*)', 'count')
              .addSelect('AVG(ms.progress)', 'progress')
              .from('delivery_milestone', 'ms')
              .where('ms.deleted_at IS NULL AND ms.project_id IN (' + sub.sql + ')', sub.params)
              .groupBy('ms.status')
              .getRawMany();
          }
          if (kind === 'ticket')
            result.sla = await q
              .clone()
              .select(
                'SUM(CASE WHEN COALESCE(' +
                  q.alias +
                  '.first_response_at,' +
                  q.alias +
                  '.closed_at,UTC_TIMESTAMP(6)) > ' +
                  q.alias +
                  '.response_due_at THEN 1 ELSE 0 END)',
                'responseBreaches',
              )
              .addSelect(
                'SUM(CASE WHEN COALESCE(' +
                  q.alias +
                  '.resolved_at,' +
                  q.alias +
                  '.closed_at,UTC_TIMESTAMP(6)) > ' +
                  q.alias +
                  '.dueAt THEN 1 ELSE 0 END)',
                'resolutionBreaches',
              )
              .getRawOne();
          if (kind === 'lead') {
            const converted = await q
              .clone()
              .andWhere(q.alias + '.converted_customer_id IS NOT NULL')
              .getCount();
            result.converted = converted;
            result.conversionRate = count ? Math.round((converted * 10000) / count) / 100 : null;
          }
          if (kind === 'success') {
            const visible = this.sub(q.clone(), 'health_visible_');
            result.health = await q
              .clone()
              .andWhere(
                'NOT EXISTS(SELECT 1 FROM customer_success_plan latest_health WHERE latest_health.customer_id=' +
                  q.alias +
                  '.customer_id AND latest_health.id IN (' +
                  visible.sql +
                  ') AND (latest_health.updated_at>' +
                  q.alias +
                  '.updated_at OR (latest_health.updated_at=' +
                  q.alias +
                  '.updated_at AND latest_health.id>' +
                  q.alias +
                  '.id)))',
                visible.params,
              )
              .select(q.alias + '.health', 'health')
              .addSelect('COUNT(*)', 'count')
              .groupBy(q.alias + '.health')
              .getRawMany();
            result.outcomes = await q
              .clone()
              .select(q.alias + '.kind', 'kind')
              .addSelect(q.alias + '.status', 'status')
              .addSelect('COUNT(*)', 'count')
              .groupBy(q.alias + '.kind')
              .addGroupBy(q.alias + '.status')
              .getRawMany();
          }
          return result;
        };
        sections[kind] = {
          authorized: true,
          totalVisible,
          current: await metric(cohort(period.from, period.to)),
          previous: await metric(cohort(period.previousFrom, period.previousTo)),
        };
      }
      return { period, generatedAt: new Date(), sections };
    });
  }
  async choices(user: string) {
    const owners = new Set<string>(),
      departments = new Set<string>();
    for (const kind of OVERVIEW_KINDS) {
      try {
        const q = await this.query(kind, user);
        for (const row of await q
          .select(q.alias + '.ownerId', 'ownerId')
          .addSelect(q.alias + '.departmentId', 'departmentId')
          .distinct(true)
          .getRawMany()) {
          owners.add(row.ownerId);
          if (row.departmentId) departments.add(row.departmentId);
        }
      } catch (error) {
        if (!(error instanceof ForbiddenException)) throw error;
      }
    }
    const ownerItems = owners.size
      ? await this.db.query('SELECT id value,display_name label FROM sys_user WHERE id IN (?)', [
          [...owners],
        ])
      : [];
    const departmentItems = departments.size
      ? await this.db.query('SELECT id value,name label FROM sys_department WHERE id IN (?)', [
          [...departments],
        ])
      : [];
    return { owners: ownerItems, departments: departmentItems };
  }
  async lifecycle(id: string, user: string, dto = new LifecycleQueryDto()) {
    await this.crm.get('customer', id, user);
    const kinds = [...OVERVIEW_KINDS, 'contact', 'activity'];
    return this.db.transaction('REPEATABLE READ', async (m) => {
      const sections: Record<string, unknown> = {};
      const eventQueries: string[] = [];
      const eventParams: Record<string, unknown> = {};
      for (const kind of kinds) {
        try {
          const q = await this.customer(await this.query(kind, user, m), kind, id, user, m);
          const [items, total] = await q
            .clone()
            .orderBy(q.alias + '.createdAt', 'DESC')
            .addOrderBy(q.alias + '.id', 'ASC')
            .take(100)
            .getManyAndCount();
          sections[kind] = { authorized: true, items, total };
          const sub = this.sub(q, 'events_' + kind + '_');
          Object.assign(eventParams, sub.params);
          eventQueries.push(
            "(log.resourceType='" +
              (kind === 'receipt' ? 'payment' : kind) +
              "' AND log.resourceId IN (" +
              sub.sql +
              '))',
          );
        } catch (error) {
          if (!(error instanceof ForbiddenException)) throw error;
          sections[kind] = { authorized: false };
        }
      }
      const [events, eventTotal] = eventQueries.length
        ? await m
            .getRepository(OperationLogEntity)
            .createQueryBuilder('log')
            .select([
              'log.id',
              'log.action',
              'log.resourceType',
              'log.resourceId',
              'log.userId',
              'log.createdAt',
              'log.summary',
              'log.result',
            ])
            .where('(' + eventQueries.join(' OR ') + ')', eventParams)
            .andWhere("log.result='SUCCESS'")
            .andWhere(
              dto.q?.trim()
                ? '(log.summary LIKE :event_search OR log.action LIKE :event_search OR EXISTS(SELECT 1 FROM sys_user actor WHERE actor.id=log.user_id AND actor.display_name LIKE :event_search))'
                : '1=1',
              { event_search: '%' + (dto.q?.trim() || '') + '%' },
            )
            // Sorting happens before pagination so older pages cannot skip or repeat events.
            .orderBy('log.createdAt', dto.sort === 'earliest' ? 'ASC' : 'DESC')
            .addOrderBy('log.id', 'ASC')
            .skip((dto.page - 1) * dto.pageSize)
            .take(dto.pageSize)
            .getManyAndCount()
        : ([[], 0] as const);
      const actors = events.length
        ? await m.getRepository(UserEntity).find({
            withDeleted: true,
            where: {
              id: In([...new Set(events.map((e) => e.userId).filter((v): v is string => !!v))]),
            },
            select: { id: true, displayName: true },
          })
        : [];
      const actorNames = new Map(actors.map((a) => [a.id, a.displayName]));
      const normalized = [];
      for (const event of events) {
        if (event.resourceType === 'payment') {
          // Resolve using authorized facts, independent of the current receipt page.
          let receipt: any = null;
          try {
            receipt = await (
              await this.finance.query('receipt', user, m)
            )
              .andWhere('record.id=:event_receipt', { event_receipt: event.resourceId })
              .getOne();
          } catch (error) {
            if (!(error instanceof ForbiddenException)) throw error;
          }
          if (receipt) {
            const plan = await (
              await this.finance.query('payment', user, m)
            )
              .andWhere('record.id=:event_plan', { event_plan: receipt.planId })
              .getOne();
            if (!plan) continue;
            normalized.push({
              ...event,
              actorName: event.userId ? actorNames.get(event.userId) || '已停用用户' : '系统',
              target: {
                businessType: 'receipt',
                recordId: plan.id,
                receiptId: receipt.id,
                planId: plan.id,
              },
            });
            continue;
          }
          const plan = await (
            await this.finance.query('payment', user, m)
          )
            .andWhere('record.id=:event_plan', { event_plan: event.resourceId })
            .getOne();
          if (!plan) continue;
          normalized.push({
            ...event,
            actorName: event.userId ? actorNames.get(event.userId) || '已停用用户' : '系统',
            target: { businessType: 'payment', recordId: plan.id, planId: plan.id },
          });
        } else
          normalized.push({
            ...event,
            actorName: event.userId ? actorNames.get(event.userId) || '已停用用户' : '系统',
            target: { businessType: event.resourceType, recordId: event.resourceId },
          });
      }
      // Resolve only names the current account can still read; never widen event authorization.
      const targetNames = new Map<string, string>();
      const targetIds = new Map<string, Set<string>>();
      const addTarget = (kind: string | null | undefined, id?: string | null) => {
        if (!kind || !id) return;
        const ids = targetIds.get(kind) ?? new Set<string>();
        ids.add(id);
        targetIds.set(kind, ids);
      };
      for (const event of normalized) {
        addTarget(event.target.businessType, event.target.recordId);
        // Receipt events link to the receivable plan, so resolve both display names.
        addTarget('receipt', event.target.receiptId);
        addTarget('payment', event.target.planId);
      }
      for (const [kind, ids] of targetIds) {
        try {
          const q = await this.query(kind, user, m);
          const rows: Array<{ id: string; name: string }> = await q
            .select(q.alias + '.id', 'id')
            .addSelect(q.alias + '.name', 'name')
            .andWhere(q.alias + '.id IN (:...lifecycle_target_ids)', {
              lifecycle_target_ids: [...ids],
            })
            .getRawMany();
          for (const row of rows) targetNames.set(kind + ':' + row.id, row.name);
        } catch (error) {
          if (!(error instanceof ForbiddenException)) throw error;
        }
      }
      const visibleEvents = normalized.map((event) => ({
        ...event,
        targetName:
          targetNames.get('receipt:' + event.target.receiptId) ??
          targetNames.get('payment:' + event.target.planId) ??
          targetNames.get(event.target.businessType + ':' + event.target.recordId) ??
          null,
      }));
      return {
        sections,
        events: visibleEvents,
        eventTotal,
        eventPage: dto.page,
        eventPageSize: dto.pageSize,
        eventSort: dto.sort,
        limits: { recordsPerSection: 100, events: dto.pageSize },
      };
    });
  }
}
