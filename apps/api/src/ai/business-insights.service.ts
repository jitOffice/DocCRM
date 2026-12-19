import type { SelectQueryBuilder } from 'typeorm';
import { prefixQueryParameters } from '../common/utils/prefix-query-parameters';
import { TicketService } from '../operations/ticket.service';
import { DeliveryService } from '../operations/delivery.service';
import { SuccessPlanService } from '../operations/success-plan.service';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { CrmService } from '../crm/crm.service';
import { FinanceService } from '../finance/finance.service';
import { PermissionService } from '../rbac/permission.service';
import { scaled, money } from '../finance/decimal';
export const ANALYSIS_TYPES = [
  'customer',
  'lead',
  'opportunity',
  'quote',
  'contract',
  'payment',
] as const;
export type AnalysisType = (typeof ANALYSIS_TYPES)[number];
const SEARCH_FIELDS: Record<AnalysisType, readonly string[]> = {
  customer: ['name', 'shortName', 'customerCode'],
  lead: ['name', 'companyName', 'contactName'],
  opportunity: ['name', 'opportunityCode'],
  quote: ['name', 'quoteCode'],
  contract: ['name', 'contractCode'],
  payment: ['name'],
};
export interface BusinessAccessRef {
  kind: string;
  ids: string[];
}
export interface BusinessMetric {
  label: string;
  value: string;
  type: 'FACT' | 'CALCULATION';
}
export interface BusinessSnapshot {
  kind: AnalysisType;
  id: string;
  name: string;
  metrics: BusinessMetric[];
  accessRefs: BusinessAccessRef[];
  scopeNote: string;
  customerId?: string;
}
@Injectable()
export class BusinessInsightsService {
  constructor(
    private readonly crm: CrmService,
    private readonly finance: FinanceService,
    private readonly permissions: PermissionService,
    private readonly tickets: TicketService,
    private readonly delivery: DeliveryService,
    private readonly success: SuccessPlanService,
  ) {}
  private isFinance(kind: string) {
    return ['quote', 'contract', 'payment'].includes(kind);
  }
  private query(kind: string, user: string): Promise<SelectQueryBuilder<any>> {
    if (kind === 'ticket') return this.tickets.query(user);
    if (kind === 'delivery') return this.delivery.query(user);
    if (kind === 'success') return this.success.query(user);
    return this.isFinance(kind)
      ? this.finance.query(kind as 'quote' | 'contract' | 'payment', user)
      : this.crm.query(kind as keyof typeof import('../crm/entities').CRM_ENTITIES, user);
  }
  private get(kind: AnalysisType, id: string, user: string) {
    return this.isFinance(kind)
      ? this.finance.get(kind as 'quote' | 'contract' | 'payment', id, user)
      : this.crm.get(kind as 'customer' | 'lead' | 'opportunity', id, user);
  }
  private applySearch(query: SelectQueryBuilder<any>, kind: AnalysisType, q: string) {
    const keyword = q.trim();
    if (!keyword) return;
    const metadata = query.expressionMap?.mainAlias?.metadata;
    const fields = (SEARCH_FIELDS[kind] ?? ['name']).filter(
      (field) => !metadata || Boolean(metadata.findColumnWithPropertyName(field)),
    );
    if (!fields.length) return;
    const escaped = keyword.replace(/[!%_]/g, (match) => '!' + match);
    query.andWhere(
      '(' +
        fields
          .map((field) => query.alias + '.' + field + " LIKE :insight_search ESCAPE '!'")
          .join(' OR ') +
        ')',
      { insight_search: '%' + escaped + '%' },
    );
  }
  async options(kind: AnalysisType, q: string | undefined, user: string) {
    const query = await this.query(kind, user);
    if (q) this.applySearch(query, kind, q);
    const [rows, total] = await query
      .orderBy(query.alias + '.updatedAt', 'DESC')
      .addOrderBy(query.alias + '.id', 'ASC')
      .take(20)
      .getManyAndCount();
    return {
      items: rows.map((row) => ({ id: row.id, name: row.name })),
      total,
      hasMore: total > rows.length,
    };
  }
  async allowed(refs: BusinessAccessRef[], user: string) {
    try {
      for (const ref of refs) {
        if (!ref.ids.length) continue;
        const query = await this.query(ref.kind, user);
        const count = await query
          .andWhere(query.alias + '.id IN (:...insight_ids)', { insight_ids: ref.ids })
          .getCount();
        if (count !== new Set(ref.ids).size) return false;
      }
      return true;
    } catch {
      return false;
    }
  }
  async snapshot(kind: AnalysisType, id: string, user: string): Promise<BusinessSnapshot> {
    if (!(await this.permissions.hasPermission(user, 'ai:workspace:use')))
      throw new ForbiddenException('没有使用业务智能的权限');
    const root = await this.get(kind, id, user);
    const metrics: BusinessMetric[] = [];
    const refs: BusinessAccessRef[] = [{ kind, ids: [id] }];
    const add = (label: string, value: unknown, type: BusinessMetric['type'] = 'FACT') => {
      if (value !== null && value !== undefined && value !== '')
        metrics.push({ label, value: String(value), type });
    };
    for (const [field, label] of Object.entries({
      name: '业务名称',
      status: '当前业务状态',
      stage: '商机阶段',
      industry: '所属行业',
      source: '业务来源',
      customerType: '客户类型',
      riskLevel: '已登记风险等级',
      qualification: '已登记资格评估',
      amount: '业务金额',
      estimatedAmount: '线索预估金额',
      totalAmount: '报价总额',
      currency: '币种',
      probability: '业务录入赢单概率（非 AI 预测）',
      expectedCloseDate: '预计成交日期',
      validUntil: '报价有效期',
      signDate: '合同签署日期',
      dueDate: '应收日期',
      receivedAmount: '累计已收金额',
      remainingAmount: '当前未收金额',
    }))
      add(label, root[field], field === 'remainingAmount' ? 'CALCULATION' : 'FACT');
    add('数据读取时间', new Date().toISOString());
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    if (kind === 'payment')
      add(
        '是否已经逾期',
        String(root.dueDate) < today && scaled(String(root.remainingAmount || '0'), 2) > 0n
          ? '是（按当前应收日与余额计算）'
          : '否',
        'CALCULATION',
      );
    if (
      kind === 'opportunity' &&
      root.expectedCloseDate &&
      !['WON', 'LOST'].includes(String(root.stage))
    )
      add(
        '预计成交日期是否已过',
        String(root.expectedCloseDate) < today ? '是' : '否',
        'CALCULATION',
      );
    if (kind === 'quote' && root.validUntil)
      add('报价有效期是否已过', String(root.validUntil) < today ? '是' : '否', 'CALCULATION');
    let customerId =
      kind === 'customer' ? id : typeof root.customerId === 'string' ? root.customerId : undefined;
    if (kind === 'payment' && typeof root.contractId === 'string' && !customerId) {
      const contract = await this.finance.get('contract', root.contractId, user);
      customerId = String(contract.customerId);
      refs.push({ kind: 'contract', ids: [contract.id] });
    }
    const relatedContactNames = new Map<string, string>();
    if (customerId) {
      for (const child of [
        'contact',
        'opportunity',
        'task',
        'activity',
        'quote',
        'contract',
        'payment',
      ]) {
        const label: Record<string, string> = {
          contact: '联系人',
          opportunity: '商机',
          task: '任务',
          activity: '活动',
          quote: '报价',
          contract: '合同',
          payment: '应收计划',
        };
        if (!(await this.permissions.hasPermission(user, 'crm:' + child + ':read'))) {
          add(label[child] + '指标', '未获读取授权');
          continue;
        }
        try {
          const query = await this.query(child, user);
          if (child === 'payment') {
            const contracts = await this.finance.query('contract', user);
            contracts
              .select(contracts.alias + '.id')
              .andWhere(contracts.alias + '.customerId=:insight_customer', {
                insight_customer: customerId,
              });
            const { sql, params } = prefixQueryParameters(
              contracts.getQuery(),
              contracts.getParameters(),
              'insight_',
            );
            query.andWhere(query.alias + '.contractId IN (' + sql + ')', params);
          } else
            query.andWhere(query.alias + '.customerId=:insight_customer', {
              insight_customer: customerId,
            });
          const orderField = child === 'activity' ? 'occurredAt' : 'updatedAt';
          const rows = await query
            .orderBy(query.alias + '.' + orderField, 'DESC')
            .addOrderBy(query.alias + '.id', 'ASC')
            .take(200)
            .getMany();
          refs.push({ kind: child, ids: rows.map((row) => row.id) });
          add('可见近 200 条' + label[child] + '中的记录数', rows.length, 'CALCULATION');
          if (rows.length > 20)
            add(
              label[child] + '明细范围',
              '仅向 AI 提供最近 20 条明细；当前授权范围内符合条件的记录共 ' + rows.length + ' 条',
              'CALCULATION',
            );
          if (rows.length === 200)
            add(label[child] + '分析范围', '达到 200 条上限，仅分析当前可见的最近记录');
          if (child === 'opportunity') {
            const open = rows.filter((row) => !['WON', 'LOST'].includes(String(row.stage)));
            add(
              '进行中商机金额（CNY，当前样本）',
              money(
                open
                  .filter((row) => row.currency === 'CNY')
                  .reduce((sum, row) => sum + scaled(String(row.amount), 2), 0n),
              ),
              'CALCULATION',
            );
            add(
              '已登记高风险商机数（当前样本）',
              open.filter((row) => row.riskLevel === 'HIGH').length,
              'CALCULATION',
            );
          }
          if (child === 'contact') {
            for (const row of rows)
              relatedContactNames.set(String(row.id), String(row.name));
            for (const [index, row] of rows.slice(0, 20).entries())
              add(
                '客户联系人 ' + (index + 1),
                JSON.stringify({
                  name: row.name,
                  position: row.position,
                  department: row.departmentName,
                  decisionRole: row.decisionRole,
                  isPrimary: row.isPrimary,
                  phone: row.phone,
                  email: row.email,
                }),
                'FACT',
              );
          }
          if (child === 'task') {
            add(
              '逾期未完成任务数（当前样本）',
              rows.filter(
                (row) =>
                  !['COMPLETED', 'CANCELLED'].includes(String(row.status)) &&
                  new Date(String(row.dueAt)).getTime() < Date.now(),
              ).length,
              'CALCULATION',
            );
            for (const [index, row] of rows.slice(0, 20).entries())
              add(
                '客户待办任务 ' + (index + 1),
                JSON.stringify({
                  name: row.name,
                  description: String(row.description || '').slice(0, 500),
                  status: row.status,
                  priority: row.priority,
                  dueAt: row.dueAt,
                  completedAt: row.completedAt,
                }),
                'FACT',
              );
          }
          if (child === 'activity') {
            add(
              '近 30 天活动数（当前样本）',
              rows.filter(
                (row) => new Date(String(row.occurredAt)).getTime() >= Date.now() - 30 * 86400000,
              ).length,
              'CALCULATION',
            );
            for (const [index, row] of rows.slice(0, 20).entries())
              add(
                '客户跟进活动 ' + (index + 1),
                JSON.stringify({
                  name: row.name,
                  type: row.type,
                  content: String(row.content || '').slice(0, 1000),
                  occurredAt: row.occurredAt,
                  contactName: row.contactId
                    ? relatedContactNames.get(String(row.contactId)) || '关联联系人'
                    : undefined,
                }),
                'FACT',
              );
          }
          if (child === 'payment') {
            const eligible = rows.filter(
              (row) => row.status !== 'CANCELLED' && row.currency === 'CNY',
            );
            const remaining = (row: Record<string, unknown>) =>
              scaled(String(row.amount), 2) - scaled(String(row.receivedAmount), 2);
            add(
              '未收金额（CNY，当前样本）',
              money(eligible.reduce((sum, row) => sum + remaining(row), 0n)),
              'CALCULATION',
            );
            add(
              '逾期未收金额（CNY，当前样本）',
              money(
                eligible
                  .filter((row) => String(row.dueDate) < today)
                  .reduce((sum, row) => sum + remaining(row), 0n),
              ),
              'CALCULATION',
            );
          }
        } catch (error) {
          if (error instanceof ForbiddenException)
            add(label[child] + '指标', '当前数据范围不可读取');
          else throw error;
        }
      }
    }
    if (customerId)
      for (const child of ['delivery', 'ticket', 'success'] as const) {
        const label = {
          delivery: '交付',
          ticket: '服务工单与客户反馈',
          success: '人工客户健康与续约',
        }[child];
        try {
          const query = await this.query(child, user),
            alias = query.alias;
          if (child === 'delivery') {
            const contracts = await this.finance.query('contract', user);
            const ids = contracts
              .select(contracts.alias + '.id')
              .andWhere(contracts.alias + '.customerId=:health_customer', {
                health_customer: customerId,
              });
            const { sql, params: bound } = prefixQueryParameters(
              ids.getQuery(),
              ids.getParameters(),
              'health_',
            );
            query.andWhere(alias + '.contractId IN (' + sql + ')', bound);
          } else
            query.andWhere(alias + '.customerId=:health_customer', { health_customer: customerId });
          const rows = await query
            .orderBy(alias + '.updatedAt', 'DESC')
            .addOrderBy(alias + '.id', 'ASC')
            .take(200)
            .getMany();
          refs.push({ kind: child, ids: rows.map((r) => r.id) });
          add('可见近200条' + label + '记录数', rows.length, 'CALCULATION');
          for (const [index, r] of rows.slice(0, 20).entries()) {
            add(
              label + '记录 ' + (index + 1),
              JSON.stringify(
                child === 'delivery'
                  ? { name: r.name, status: r.status, dueDate: r.dueDate, acceptedAt: r.acceptedAt }
                  : child === 'ticket'
                    ? {
                        name: r.name,
                        status: r.status,
                        dueAt: r.dueAt,
                        firstResponseAt: r.firstResponseAt,
                        resolvedAt: r.resolvedAt,
                        feedbackRating: r.feedbackRating,
                        feedbackComment: String(r.feedbackComment || '').slice(0, 500),
                        feedbackReference: r.feedbackReference,
                      }
                    : {
                        name: r.name,
                        kind: r.kind,
                        status: r.status,
                        manualHealth: r.health,
                        manualAssessment: String(r.assessment || '').slice(0, 500),
                        targetDate: r.targetDate,
                        hasOutcomeContract: !!r.outcomeContractId,
                      },
              ),
            );
          }
          if (rows.length === 200)
            add(label + '分析范围', '仅含当前授权最近200条，历史证据可能不足');
        } catch (error) {
          if (error instanceof ForbiddenException)
            add(label + '指标', '未获得读取授权，不能据此推断风险');
          else throw error;
        }
      }
    return {
      kind,
      id,
      name: String(root.name),
      metrics,
      accessRefs: refs,
      customerId,
      scopeNote:
        '仅基于当前授权记录；关联指标每类最多分析最近 200 条，不包含无权读取的财务数据。计算结果不等于校准预测概率或正式审批结论。',
    };
  }
}
