import { ForbiddenException, Injectable } from '@nestjs/common';
import { DataSource, type SelectQueryBuilder } from 'typeorm';
import { CrmService } from '../crm/crm.service';
import { CloseoutService } from './closeout.service';
import { PermissionService } from '../rbac/permission.service';
import { DepartmentEntity } from '../database/entities/department.entity';
import { UserEntity } from '../database/entities/user.entity';
import { DeliveryMilestoneEntity } from '../operations/delivery.entity';
import { money, scaled } from '../finance/decimal';
import type { BusinessDashboard } from '@doccrm/shared';
type Query = SelectQueryBuilder<any>;
const normalizeMoney = (value: string) => money(scaled(value, 2));
@Injectable()
export class DashboardService {
  constructor(
    private readonly db: DataSource,
    private readonly crm: CrmService,
    private readonly overview: CloseoutService,
    private readonly permissions: PermissionService,
  ) {}

  async dashboard(user: string, requested?: 'SELF' | 'TEAM' | 'ALL') {
    return this.db.transaction('REPEATABLE READ', async (m) => {
      const base = await this.crm.dashboard(user, requested, m);
      if (!(await this.permissions.hasPermission(user, 'bi:overview:read'))) return base;
      const unavailable: string[] = [];
      const queries = new Map<string, Query>();
      for (const kind of [
        'customer',
        'lead',
        'opportunity',
        'task',
        'activity',
        'quote',
        'contract',
        'payment',
        'receipt',
        'delivery',
        'ticket',
      ]) {
        try {
          const q = await this.overview.query(kind, user, m);
          if (base.perspective === 'SELF')
            q.andWhere(q.alias + '.ownerId = :dashboardSelf', { dashboardSelf: user });
          queries.set(kind, q);
        } catch (error) {
          if (!(error instanceof ForbiddenException)) throw error;
          unavailable.push(kind);
        }
      }
      const q = (kind: string) => queries.get(kind)?.clone();
      const group = async (kind: string, field: string) => {
        const query = q(kind);
        return query
          ? query
              .select(query.alias + '.' + field, 'label')
              .addSelect('COUNT(*)', 'count')
              .groupBy(query.alias + '.' + field)
              .getRawMany<{ label: string; count: string }>()
          : [];
      };
      const count = async (kind: string, condition?: string) => {
        const query = q(kind);
        if (!query) return null;
        if (condition) query.andWhere('(' + condition.replaceAll('$', query.alias) + ')');
        return query.getCount();
      };
      const currencies = new Map<string, BusinessDashboard['currencies'][number]>();
      const bucket = (currency: string) => {
        let row = currencies.get(currency);
        if (!row) {
          row = {
            currency,
            opportunityAmount: '0.00',
            wonAmount: '0.00',
            lostAmount: '0.00',
            quoteAmount: '0.00',
            contractAmount: '0.00',
            receivableAmount: '0.00',
            receivedAmount: '0.00',
            outstandingAmount: '0.00',
            overdueAmount: '0.00',
            collectionRate: null,
          };
          currencies.set(currency, row);
        }
        return row;
      };
      const amounts = async (
        kind: string,
        field: string,
        metric: keyof ReturnType<typeof bucket>,
        condition?: string,
      ) => {
        const query = q(kind);
        if (!query) return;
        if (condition) query.andWhere('(' + condition.replaceAll('$', query.alias) + ')');
        const rows = await query
          .select(query.alias + '.currency', 'currency')
          .addSelect('COALESCE(SUM(' + query.alias + '.' + field + '),0)', 'amount')
          .groupBy(query.alias + '.currency')
          .getRawMany<{ currency: string; amount: string }>();
        for (const row of rows)
          Object.assign(bucket(row.currency), { [metric]: normalizeMoney(row.amount) });
      };
      // All sums remain database DECIMAL strings and use the existing fixed-point money tools.
      await amounts('opportunity', 'amount', 'opportunityAmount');
      await amounts('opportunity', 'amount', 'wonAmount', "$.stage='WON'");
      await amounts('opportunity', 'amount', 'lostAmount', "$.stage='LOST'");
      await amounts('quote', 'totalAmount', 'quoteAmount', "$.status<>'CANCELLED'");
      await amounts('contract', 'amount', 'contractAmount', "$.status IN ('SIGNED','COMPLETED')");
      await amounts('receipt', 'amount', 'receivedAmount', '$.reversedAt IS NULL');
      const payment = q('payment');
      if (payment) {
        payment.andWhere(payment.alias + ".status<>'CANCELLED'");
        // Balance requires a currently signed contract; closed/archived contracts are not active receivables.
        payment.andWhere(
          'EXISTS (SELECT 1 FROM contract active_contract WHERE active_contract.id=' +
            payment.alias +
            ".contract_id AND active_contract.deleted_at IS NULL AND active_contract.status='SIGNED')",
        );
        const rows = await payment
          .select(payment.alias + '.currency', 'currency')
          .addSelect('COALESCE(SUM(' + payment.alias + '.amount),0)', 'receivable')
          .addSelect('COALESCE(SUM(' + payment.alias + '.received_amount),0)', 'allocated')
          .addSelect(
            'COALESCE(SUM(' + payment.alias + '.amount-' + payment.alias + '.received_amount),0)',
            'outstanding',
          )
          .addSelect(
            'COALESCE(SUM(CASE WHEN ' +
              payment.alias +
              ".due_date < DATE(CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00')) THEN " +
              payment.alias +
              '.amount-' +
              payment.alias +
              '.received_amount ELSE 0 END),0)',
            'overdue',
          )
          .groupBy(payment.alias + '.currency')
          .getRawMany();
        for (const row of rows) {
          const item = bucket(row.currency);
          item.receivableAmount = normalizeMoney(row.receivable);
          item.outstandingAmount = normalizeMoney(row.outstanding);
          item.overdueAmount = normalizeMoney(row.overdue);
          const total = scaled(row.receivable, 2),
            allocated = scaled(row.allocated, 2);
          item.collectionRate = total ? Number((allocated * 10000n) / total) / 100 : null;
        }
      }
      const trends: BusinessDashboard['trends'] = [];
      const businessNow = new Date(Date.now() + 8 * 3600000);
      const firstMonth = new Date(
        Date.UTC(businessNow.getUTCFullYear(), businessNow.getUTCMonth() - 5, 1) - 8 * 3600000,
      );
      for (const kind of ['customer', 'opportunity', 'contract', 'receipt']) {
        const query = q(kind);
        if (!query) continue;
        const a = query.alias,
          field =
            kind === 'contract' ? 'signDate' : kind === 'receipt' ? 'receivedAt' : 'createdAt';
        const month =
          field === 'signDate'
            ? 'DATE_FORMAT(' + a + '.' + field + ",'%Y-%m')"
            : 'DATE_FORMAT(CONVERT_TZ(' + a + '.' + field + ",'+00:00','+08:00'),'%Y-%m')";
        query.andWhere(
          a + '.' + field + ' >= :trendFrom AND ' + a + '.' + field + ' <= :trendNow',
          {
            trendFrom:
              kind === 'contract'
                ? new Date(firstMonth.getTime() + 8 * 3600000).toISOString().slice(0, 7) + '-01'
                : firstMonth,
            trendNow: new Date(),
          },
        );
        if (kind === 'contract') query.andWhere(a + ".status IN ('SIGNED','COMPLETED')");
        if (kind === 'receipt') query.andWhere(a + '.reversedAt IS NULL');
        query.select(month, 'month').addSelect('COUNT(*)', 'count').groupBy(month);
        if (kind !== 'customer')
          query
            .addSelect(a + '.currency', 'currency')
            .addSelect('SUM(' + a + '.amount)', 'amount')
            .addGroupBy(a + '.currency');
        const rows = await query.orderBy('month', 'ASC').getRawMany();
        for (const row of rows)
          trends.push({
            kind,
            month: row.month,
            count: Number(row.count),
            currency: row.currency ?? null,
            amount: row.amount ? normalizeMoney(row.amount) : null,
          });
      }
      const departments = new Map<string, BusinessDashboard['departments'][number]>();
      const department = (id: string | null) => {
        const key = id ?? '';
        let row = departments.get(key);
        if (!row) {
          row = {
            id,
            name: '未归属部门',
            customerCount: 0,
            leadCount: 0,
            taskCount: 0,
            completedTaskCount: 0,
            deliveryCount: 0,
            completedDeliveryCount: 0,
            currencies: [],
          };
          departments.set(key, row);
        }
        return row;
      };
      for (const kind of ['customer', 'lead', 'task', 'delivery', 'opportunity', 'receipt']) {
        const query = q(kind);
        if (!query) continue;
        const a = query.alias;
        query
          .select(a + '.departmentId', 'departmentId')
          .addSelect('COUNT(*)', 'count')
          .groupBy(a + '.departmentId');
        if (kind === 'task' || kind === 'delivery')
          query.addSelect(
            'SUM(CASE WHEN ' +
              a +
              ".status='" +
              (kind === 'task' ? 'COMPLETED' : 'ACCEPTED') +
              "' THEN 1 ELSE 0 END)",
            'completed',
          );
        if (kind === 'receipt') query.andWhere(a + '.reversedAt IS NULL');
        if (kind === 'opportunity' || kind === 'receipt') {
          query
            .addSelect(a + '.currency', 'currency')
            .addSelect('SUM(' + a + '.amount)', 'amount')
            .addGroupBy(a + '.currency');
          if (kind === 'opportunity')
            query.addSelect(
              'SUM(CASE WHEN ' + a + ".stage='WON' THEN " + a + '.amount ELSE 0 END)',
              'won',
            );
        }
        for (const row of await query.getRawMany()) {
          const item = department(row.departmentId);
          if (kind === 'customer') item.customerCount = Number(row.count);
          if (kind === 'lead') item.leadCount = Number(row.count);
          if (kind === 'task') {
            item.taskCount = Number(row.count);
            item.completedTaskCount = Number(row.completed);
          }
          if (kind === 'delivery') {
            item.deliveryCount = Number(row.count);
            item.completedDeliveryCount = Number(row.completed);
          }
          if (row.currency) {
            let cash = item.currencies.find((c) => c.currency === row.currency);
            if (!cash) {
              cash = {
                currency: row.currency,
                opportunityAmount: '0.00',
                wonAmount: '0.00',
                receivedAmount: '0.00',
              };
              item.currencies.push(cash);
            }
            if (kind === 'receipt') cash.receivedAmount = normalizeMoney(row.amount);
            else {
              cash.opportunityAmount = normalizeMoney(row.amount);
              cash.wonAmount = normalizeMoney(row.won);
            }
          }
        }
      }
      const visibleIds = [...departments.keys()].filter(Boolean);
      if (visibleIds.length)
        for (const dep of await m
          .getRepository(DepartmentEntity)
          .createQueryBuilder('dep')
          .where('dep.id IN (:...visibleIds)', { visibleIds })
          .getMany())
          department(dep.id).name = dep.name;
      const recent: BusinessDashboard['recent'] = [];
      for (const kind of ['customer', 'activity', 'contract', 'receipt', 'ticket']) {
        const query = q(kind);
        if (!query) continue;
        if (kind === 'receipt') query.andWhere(query.alias + '.reversedAt IS NULL');
        for (const row of await query
          .select([query.alias + '.id', query.alias + '.name', query.alias + '.updatedAt'])
          .orderBy(query.alias + '.updatedAt', 'DESC')
          .addOrderBy(query.alias + '.id', 'ASC')
          .take(5)
          .getMany())
          recent.push({ kind, id: row.id, name: row.name, at: row.updatedAt.toISOString() });
      }
      const leads = await count('lead'),
        converted = await count('lead', "$.status='CONVERTED'");
      const projectQuery = q('delivery');
      const projectProgress: BusinessDashboard['projectProgress'] = [];
      if (projectQuery) {
        const a = projectQuery.alias;
        const rows = await projectQuery
          .leftJoin(
            DeliveryMilestoneEntity,
            'milestone',
            'milestone.projectId = ' + a + ".id AND milestone.status <> 'CANCELLED'",
          )
          .andWhere(a + ".status <> 'CANCELLED'")
          .select(a + '.id', 'id')
          .addSelect(a + '.name', 'name')
          .addSelect(a + '.ownerId', 'ownerId')
          .addSelect('AVG(milestone.progress)', 'progress')
          .groupBy(a + '.id')
          .addGroupBy(a + '.name')
          .addGroupBy(a + '.ownerId')
          .orderBy(a + '.dueDate', 'ASC')
          .addOrderBy(a + '.id', 'ASC')
          .limit(6)
          .getRawMany();
        for (const row of rows) {
          const owner = await m.getRepository(UserEntity).findOne({
            where: { id: row.ownerId },
            select: { id: true, displayName: true },
            withDeleted: true,
          });
          projectProgress.push({
            id: row.id,
            name: row.name,
            ownerName: owner?.displayName ?? '用户',
            progress: row.progress === null ? null : Math.floor(Number(row.progress)),
          });
        }
      }
      const business: BusinessDashboard = {
        projectProgress,
        currencies: [...currencies.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
        customerStatus: (await group('customer', 'status')).map((r) => ({
          ...r,
          count: Number(r.count),
        })),
        customerIndustry: (await group('customer', 'industry')).map((r) => ({
          ...r,
          label: r.label || '未填写',
          count: Number(r.count),
        })),
        contractStatus: (await group('contract', 'status')).map((r) => ({
          ...r,
          count: Number(r.count),
        })),
        ticketStatus: (await group('ticket', 'status')).map((r) => ({
          ...r,
          count: Number(r.count),
        })),
        leadConversionRate: leads ? Math.round(((converted ?? 0) * 10000) / leads) / 100 : null,
        delivery: {
          total: await count('delivery'),
          active: await count('delivery', "$.status IN ('ACTIVE','BLOCKED')"),
          completed: await count('delivery', "$.status='ACCEPTED'"),
          overdue: await count(
            'delivery',
            "$.status NOT IN ('ACCEPTED','CANCELLED') AND $.due_date < DATE(CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00'))",
          ),
        },
        service: {
          total: await count('ticket'),
          pending: await count('ticket', "$.status IN ('NEW','ASSIGNED')"),
          processing: await count('ticket', "$.status IN ('IN_PROGRESS','WAITING')"),
          closed: await count('ticket', "$.status='CLOSED'"),
          overdue: await count(
            'ticket',
            "($.status NOT IN ('RESOLVED','CLOSED') AND $.due_at<UTC_TIMESTAMP(6)) OR ($.status<>'CLOSED' AND $.first_response_at IS NULL AND $.response_due_at<UTC_TIMESTAMP(6))",
          ),
        },
        trends,
        departments: [...departments.values()],
        recent: recent.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20),
        unavailable,
        scopeNote:
          '按当前有效角色、功能权限及数据范围统计未删除数据；金额按原币种分别展示，不折算。合同签约金额仅含 SIGNED/COMPLETED；应收仅含 SIGNED 合同下未取消计划，余额使用计划核销金额；实际回款排除冲销。回款完成率=同口径计划已核销/应收。趋势为近六个月（客户/商机创建日、合同签约日、实际回款日）；月界采用 Asia/Shanghai。部门按记录归属统计，空部门单列；近期动态按记录更新时间。',
      };
      return { ...base, business };
    });
  }
}
