import { ContractEntity } from '../finance/entities/contract.entity';
import { JitwordSessionService } from '../jitword/jitword-session.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { TicketService } from './ticket.service';
import { CrmService } from '../crm/crm.service';
import { FinanceService } from '../finance/finance.service';
import { DataScopeService } from '../rbac/data-scope.service';
import { PermissionService } from '../rbac/permission.service';
import { UserEntity } from '../database/entities/user.entity';
import { OperationLogEntity } from '../database/entities/operation-log.entity';
import { money, scaled } from '../finance/decimal';
import { notify } from '../notifications/writer';
import { SuccessPlanEntity as Plan } from './success-plan.entity';
import type {
  CreateSuccessPlanDto,
  ExecuteSuccessDto,
  SuccessQueryDto,
  SuccessStateDto,
  UpdateSuccessPlanDto,
} from './success-plan.dto';
const TERMINAL = ['WON', 'LOST', 'CANCELLED'];
const NEXT: Record<string, string[]> = {
  PLANNED: ['IN_PROGRESS', 'AT_RISK', 'CANCELLED'],
  IN_PROGRESS: ['AT_RISK', 'WON', 'LOST', 'CANCELLED'],
  AT_RISK: ['IN_PROGRESS', 'WON', 'LOST', 'CANCELLED'],
};
@Injectable()
export class SuccessPlanService {
  constructor(
    private readonly db: DataSource,
    private readonly jitwordSessions: JitwordSessionService,
    private readonly crm: CrmService,
    private readonly finance: FinanceService,
    private readonly tickets: TicketService,
    private readonly scopes: DataScopeService,
    private readonly permissions: PermissionService,
  ) {}
  private async permit(action: string, user: string, row?: Plan) {
    if (!(await this.permissions.hasPermission(user, 'ops:success:' + action)))
      throw new ForbiddenException('没有执行客户成功操作的权限');
    if (row)
      await this.scopes.assertCanAccess(user, 'success', action, {
        resourceId: row.id,
        ownerUserId: row.ownerId,
        departmentId: row.departmentId,
        teamIds: row.teamId ? [row.teamId] : [],
      });
  }
  private sub(query: any, prefix: string) {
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
    const q = m.getRepository(Plan).createQueryBuilder('plan');
    await this.scopes.applyQueryScope(user, 'success', 'read', q);
    const customers = this.sub(await this.crm.query('customer', user, m), 'success_customer_');
    q.andWhere('plan.customerId IN (' + customers.sql + ')', customers.params);
    for (const [field, kind] of [
      ['contractId', 'contract'],
      ['outcomeContractId', 'contract'],
      ['opportunityId', 'opportunity'],
      ['taskId', 'task'],
    ] as const) {
      let parent: any;
      try {
        parent =
          kind === 'contract'
            ? await this.finance.query(kind, user, m)
            : await this.crm.query(kind, user, m);
      } catch (error) {
        if (!(error instanceof ForbiddenException)) throw error;
      }
      if (parent) {
        const sub = this.sub(parent, 'success_' + field + '_');
        q.andWhere(
          '(plan.' + field + ' IS NULL OR plan.' + field + ' IN (' + sub.sql + '))',
          sub.params,
        );
      } else q.andWhere('plan.' + field + ' IS NULL');
    }
    try {
      const parent = this.sub(await this.tickets.query(user, m), 'success_ticket_');
      q.andWhere('(plan.ticketId IS NULL OR plan.ticketId IN (' + parent.sql + '))', parent.params);
    } catch (error) {
      if (!(error instanceof ForbiddenException)) throw error;
      q.andWhere('plan.ticketId IS NULL');
    }
    return q;
  }
  async get(id: string, user: string, m: EntityManager = this.db.manager) {
    const row = await (
      await this.query(user, m)
    )
      .andWhere('plan.id = :success_id', { success_id: id })
      .getOne();
    if (!row) throw new NotFoundException('客户成功计划不存在或不可访问');
    return row;
  }
  async list(dto: SuccessQueryDto, user: string) {
    const q = await this.query(user);
    if (dto.q)
      q.andWhere('plan.name LIKE :success_search', { success_search: '%' + dto.q.trim() + '%' });
    if (dto.status) q.andWhere('plan.status = :success_state', { success_state: dto.status });
    for (const field of [
      'customerId',
      'ticketId',
      'contractId',
      'opportunityId',
      'taskId',
      'outcomeContractId',
    ] as const)
      if (dto[field])
        q.andWhere('plan.' + field + ' = :success_' + field, {
          ['success_' + field]: dto[field],
        });
    const [items, total] = await q
      .orderBy('plan.targetDate', 'ASC')
      .addOrderBy('plan.id', 'ASC')
      .skip((dto.page - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount();
    return { items, total };
  }
  async stats(user: string) {
    const q = await this.query(user);
    return {
      byStatus: await q
        .clone()
        .select('plan.status', 'status')
        .addSelect('COUNT(*)', 'count')
        .groupBy('plan.status')
        .getRawMany(),
      plannedAmounts: await q
        .clone()
        .andWhere("plan.status NOT IN ('WON','LOST','CANCELLED')")
        .select('plan.currency', 'currency')
        .addSelect('SUM(plan.expectedAmount)', 'amount')
        .addSelect('COUNT(*)', 'count')
        .groupBy('plan.currency')
        .getRawMany(),
      scopeNote:
        '计划金额为人工录入的预计值，按币种分开汇总，不代表实际收入或校准预测。健康度为人工评估。',
    };
  }
  private async links(row: Plan, user: string) {
    if (
      typeof row.name !== 'string' ||
      row.name.trim().length < 2 ||
      typeof row.assessment !== 'string' ||
      row.assessment.trim().length < 2
    )
      throw new BadRequestException('请填写有效计划名称与人工评估依据');
    row.name = row.name.trim();
    row.assessment = row.assessment.trim();
    await this.crm.get('customer', row.customerId, user);
    if (row.ticketId) {
      const ticket = await this.tickets.get(row.ticketId, user);
      if (
        ticket.customerId !== row.customerId ||
        (ticket.contractId && ticket.contractId !== row.contractId)
      )
        throw new BadRequestException('服务工单必须与计划客户及原合同一致');
    }
    if (row.contractId) {
      const contract = await this.finance.get('contract', row.contractId, user);
      if (contract.customerId !== row.customerId)
        throw new BadRequestException('原合同与计划客户不匹配');
    }
  }
  private async log(
    m: EntityManager,
    row: Plan,
    user: string,
    action: string,
    reason: string,
    extra: Record<string, unknown> = {},
  ) {
    if (reason.trim().length < 2) throw new BadRequestException('请填写真实跟进依据或操作原因');
    await m.getRepository(OperationLogEntity).save(
      Object.assign(new OperationLogEntity(), {
        userId: user,
        action: 'success.' + action,
        resourceType: 'success',
        resourceId: row.id,
        result: 'SUCCESS',
        summary: '客户成功计划操作',
        metadata: {
          reason,
          version: row.version,
          status: row.status,
          health: row.health,
          assessment: row.assessment,
          ...extra,
        },
      }),
    );
  }
  async create(dto: CreateSuccessPlanDto, user: string) {
    return this.db.transaction(async (m) => {
      await this.permit('create', user);
      const owner = await m
        .getRepository(UserEntity)
        .findOneByOrFail({ id: user, status: 'ACTIVE' });
      const row = Object.assign(new Plan(), dto, {
        ownerId: user,
        departmentId: owner.primaryDepartmentId,
        teamId: null,
        contractId: dto.contractId || null,
        ticketId: dto.ticketId || null,
        status: 'PLANNED',
        expectedAmount: money(scaled(dto.expectedAmount, 2)),
        nextFollowUpAt: new Date(dto.nextFollowUpAt),
        version: 1,
        opportunityId: null,
        taskId: null,
        outcomeContractId: null,
      });
      if (row.ticketId) await this.tickets.lockAssociation(m, row.ticketId, user);
      await this.links(row, user);
      await this.permit('create', user, row);
      await this.permit('read', user, row);
      await m.getRepository(Plan).save(row);
      await this.log(m, row, user, 'created', dto.assessment);
      return row;
    });
  }
  private async lock(
    m: EntityManager,
    id: string,
    user: string,
    action: string,
    version: number,
    validate = true,
    nextTicketId?: string | null,
  ) {
    const initial = await this.get(id, user, m);
    for (const ticket of [
      ...new Set([initial.ticketId, nextTicketId].filter((value): value is string => !!value)),
    ].sort())
      await this.tickets.lockAssociation(m, ticket, user);
    const row = await m
      .getRepository(Plan)
      .findOneOrFail({ where: { id }, lock: { mode: 'pessimistic_write' } });
    await this.permit('read', user, row);
    await this.permit(action, user, row);
    if (validate) await this.links(row, user);
    if (row.version !== version) throw new ConflictException('计划已更新，请刷新');
    if (TERMINAL.includes(row.status)) throw new ConflictException('已关闭计划不能修改');
    return row;
  }
  async update(id: string, dto: UpdateSuccessPlanDto, user: string) {
    const result = await this.db.transaction(async (m) => {
      const row = await this.lock(m, id, user, 'update', dto.expectedVersion, false, dto.ticketId);
      const before = {
        customerId: row.customerId,
        contractId: row.contractId,
        ticketId: row.ticketId,
      };
      for (const key of [
        'name',
        'contractId',
        'ticketId',
        'kind',
        'health',
        'assessment',
        'targetDate',
        'currency',
      ] as const)
        if (dto[key] !== undefined) {
          if (dto[key] === null && !['contractId', 'ticketId'].includes(key))
            throw new BadRequestException('必填字段不能为空');
          (row as any)[key] = dto[key];
        }
      if (dto.expectedAmount !== undefined)
        row.expectedAmount = money(scaled(String(dto.expectedAmount), 2));
      if (dto.nextFollowUpAt !== undefined) {
        if (!dto.nextFollowUpAt) throw new BadRequestException('跟进时间不能为空');
        row.nextFollowUpAt = new Date(dto.nextFollowUpAt);
      }
      await this.links(row, user);
      row.version++;
      await m.getRepository(Plan).save(row);
      await this.log(m, row, user, 'updated', dto.reason, {
        before,
        after: { customerId: row.customerId, contractId: row.contractId, ticketId: row.ticketId },
      });
      return row;
    });
    await this.jitwordSessions.revokeForBusiness('success', id, 'BUSINESS_ASSOCIATION_CHANGED');
    return result;
  }
  private async renewalReady(row: Plan, user: string, m: EntityManager) {
    if (row.kind !== 'RENEWAL') return;
    if (!row.contractId)
      throw new BadRequestException('续约意向须先补齐原合同，不能将首次签约作为续约执行或达成');
    const original = await this.finance.get('contract', row.contractId, user);
    if (original.customerId !== row.customerId)
      throw new BadRequestException('原合同与续约客户不一致');
    const current = await m
      .getRepository(ContractEntity)
      .findOne({ where: { id: row.contractId }, lock: { mode: 'pessimistic_write' } });
    if (!current || !['SIGNED', 'COMPLETED'].includes(current.status))
      throw new ConflictException('续约原合同必须为已签署或已完成合同；已到期合同可继续续约');
  }
  async linkIssues(id: string, user: string) {
    const row = await this.db.getRepository(Plan).findOneBy({ id });
    if (!row) throw new NotFoundException('计划不存在');
    await this.permit('read', user, row);
    await this.crm.get('customer', row.customerId, user);
    const issues: string[] = [];
    if (row.kind === 'RENEWAL') {
      if (!row.contractId) issues.push('续约意向缺少原合同');
      else {
        try {
          const original = await this.finance.get('contract', row.contractId, user);
          if (!['SIGNED', 'COMPLETED'].includes(String(original.status)))
            issues.push('续约原合同尚未签署或已作废');
        } catch (error) {
          if (error instanceof ForbiddenException || error instanceof NotFoundException)
            issues.push('续约原合同不存在或不可访问');
          else throw error;
        }
      }
    }
    if (row.contractId) {
      try {
        const contract = await this.finance.get('contract', row.contractId, user);
        if (contract.customerId !== row.customerId) issues.push('原合同客户与计划不一致');
      } catch (error) {
        if (!(error instanceof NotFoundException || error instanceof ForbiddenException))
          throw error;
        issues.push('原合同不存在或当前不可访问');
      }
    }
    if (row.ticketId) {
      const ticket = await this.tickets.get(row.ticketId, user);
      if (
        ticket.customerId !== row.customerId ||
        (ticket.contractId && ticket.contractId !== row.contractId)
      )
        issues.push('工单与计划客户或原合同不一致，可按工单当前归属修复');
    }
    if (row.outcomeContractId) {
      const duplicate = await this.db
        .getRepository(Plan)
        .createQueryBuilder('other')
        .where('other.outcomeContractId=:outcome', { outcome: row.outcomeContractId })
        .andWhere('other.id<>:id', { id })
        .getCount();
      if (duplicate) issues.push('结果合同被多计划引用，其归属规则待业务负责人确认');
    }
    return {
      issues,
      canRepair: !!row.ticketId,
      blockedRules: ['续约原合同有效状态', '同一结果合同多计划归属'],
    };
  }
  async repairLinks(id: string, dto: { expectedVersion: number; reason: string }, user: string) {
    const result = await this.db.transaction('READ COMMITTED', async (m) => {
      const initial = await m.getRepository(Plan).findOneBy({ id });
      if (!initial) throw new NotFoundException('计划不存在');
      await this.permit('read', user, initial);
      await this.permit('update', user, initial);
      if (!initial.ticketId) throw new BadRequestException('计划没有关联工单，不能自动推断原合同');
      const ticket = await this.tickets.lockAssociation(m, initial.ticketId, user, 'update');
      const row = await m
        .getRepository(Plan)
        .findOneOrFail({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (row.version !== dto.expectedVersion || row.ticketId !== ticket.id)
        throw new ConflictException('计划或工单关联已变化，请刷新');
      await this.permit('read', user, row);
      await this.permit('update', user, row);
      const before = {
        customerId: row.customerId,
        contractId: row.contractId,
        ticketId: row.ticketId,
      };
      row.customerId = ticket.customerId;
      row.contractId = ticket.contractId;
      for (const [kind, linked] of [
        ['opportunity', row.opportunityId],
        ['task', row.taskId],
      ] as const) {
        if (linked) {
          const record = await this.crm.get(kind, linked, user);
          if (record.customerId !== row.customerId)
            throw new ConflictException('计划关联商机或任务属于其他客户，不能自动改变归属');
        }
      }
      if (row.outcomeContractId) {
        const result = await this.finance.get('contract', row.outcomeContractId, user);
        if (result.customerId !== row.customerId || result.id === row.contractId)
          throw new ConflictException('修复会破坏原合同与结果合同关系，请先核查业务依据');
      }
      await this.links(row, user);
      const after = {
        customerId: row.customerId,
        contractId: row.contractId,
        ticketId: row.ticketId,
      };
      if (JSON.stringify(before) === JSON.stringify(after)) return row;
      row.version++;
      await m.getRepository(Plan).save(row);
      await this.log(m, row, user, 'links_repaired', dto.reason, {
        before,
        after,
        ticket: {
          customerId: ticket.customerId,
          contractId: ticket.contractId,
          deliveryId: ticket.deliveryId,
        },
      });
      return row;
    });
    await this.jitwordSessions.revokeForBusiness('success', id, 'BUSINESS_ASSOCIATION_CHANGED');
    return result;
  }
  async execute(id: string, dto: ExecuteSuccessDto, user: string, kind: 'task' | 'opportunity') {
    if (dto.confirmed !== true) throw new BadRequestException('必须明确确认业务写入');
    return this.db.transaction(async (m) => {
      const row = await this.lock(m, id, user, 'execute', dto.expectedVersion);
      await this.renewalReady(row, user, m);
      if (kind === 'task' && row.taskId) return { id: row.taskId };
      if (kind === 'opportunity' && row.opportunityId) return { id: row.opportunityId };
      if (row.kind === 'RETENTION' && kind === 'opportunity')
        throw new ConflictException('客户维护计划不应直接生成销售商机');
      let result: { id: string };
      if (!(await this.permissions.hasPermission(row.ownerId, 'crm:' + kind + ':read')))
        throw new ForbiddenException('计划负责人需先取得目标业务读取权限');
      if (kind === 'task') {
        if (row.nextFollowUpAt.getTime() <= Date.now())
          throw new ConflictException('请先更新为未来跟进时间');
        result = await this.crm.createTaskInTransaction(
          {
            name: [...('客户成功跟进：' + row.name)].slice(0, 191).join(''),
            ownerId: row.ownerId,
            dueAt: row.nextFollowUpAt.toISOString(),
            status: 'TODO',
            priority: 'MEDIUM',
            customerId: row.customerId,
            description: row.assessment,
          },
          user,
          m,
        );
        row.taskId = result.id;
      } else {
        result = await this.crm.createOpportunityInTransaction(
          {
            name: row.name,
            ownerId: row.ownerId,
            customerId: row.customerId,
            amount: row.expectedAmount,
            currency: row.currency,
            riskLevel: row.health === 'AT_RISK' ? 'HIGH' : 'LOW',
            expectedCloseDate: row.targetDate,
            description: '人工确认的客户成功计划：' + row.assessment,
          },
          user,
          m,
        );
        row.opportunityId = result.id;
      }
      row.version++;
      await m.getRepository(Plan).save(row);
      await this.log(m, row, user, 'linked_' + kind, dto.reason, { resultId: result.id });
      return result;
    });
  }
  async state(id: string, dto: SuccessStateDto, user: string) {
    const result = await this.db.transaction('READ COMMITTED', async (m) => {
      const row = await this.lock(m, id, user, 'update', dto.expectedVersion);
      if (dto.confirmed !== true || !NEXT[row.status]?.includes(dto.status))
        throw new ConflictException('不允许此计划状态流转');
      if (['IN_PROGRESS', 'AT_RISK'].includes(dto.status)) await this.renewalReady(row, user, m);
      if (dto.status === 'WON') {
        if (row.kind === 'RENEWAL' && !row.contractId)
          throw new BadRequestException('续约达成须补齐原合同，不能把首次签约作为续约');
        if (!dto.outcomeContractId) throw new BadRequestException('达成计划须关联实际签署的新合同');
        await this.finance.get('contract', dto.outcomeContractId, user);
        const contract = await m
          .getRepository(ContractEntity)
          .findOneOrFail({
            where: { id: dto.outcomeContractId },
            lock: { mode: 'pessimistic_write' },
          });
        await this.finance.get('contract', dto.outcomeContractId, user);
        if (
          !['SIGNED', 'COMPLETED'].includes(String(contract.status)) ||
          contract.customerId !== row.customerId ||
          contract.id === row.contractId
        )
          throw new BadRequestException('请关联同客户实际签署的新合同');
        if (row.opportunityId) {
          const opportunity = await this.crm.get('opportunity', row.opportunityId, user);
          if (opportunity.stage !== 'WON' || contract.opportunityId !== opportunity.id)
            throw new ConflictException('关联商机必须实际成交且与新合同一致');
        }
        const reused = await m.query(
          'SELECT id FROM customer_success_plan WHERE outcome_contract_id=? AND id<>?',
          [contract.id, row.id],
        );
        if (reused.length)
          throw new ConflictException('结果合同已归属其他客户成功计划，不能重复计入续约或增购成果');
        await this.renewalReady(row, user, m);
        row.outcomeContractId = contract.id;
      }
      row.status = dto.status;
      row.version++;
      await m.getRepository(Plan).save(row);
      await this.log(m, row, user, 'state_changed', dto.reason, {
        outcomeContractId: row.outcomeContractId,
      });
      return row;
    });
    await this.jitwordSessions.revokeForBusiness('success', id, 'BUSINESS_STATE_OR_SCOPE_CHANGED');
    return result;
  }
  async history(id: string, user: string) {
    await this.get(id, user);
    return {
      items: await this.db.getRepository(OperationLogEntity).find({
        where: { resourceType: 'success', resourceId: id },
        order: { createdAt: 'DESC' },
        take: 100,
      }),
    };
  }
  async scan(now = new Date()) {
    let count = 0;
    const rows = await this.db
      .getRepository(Plan)
      .createQueryBuilder('plan')
      .where("plan.status NOT IN ('WON','LOST','CANCELLED') AND plan.nextFollowUpAt <= :now", {
        now,
      })
      .andWhere(
        "NOT EXISTS(SELECT 1 FROM sys_notification n WHERE n.recipient_id=plan.owner_id AND n.event_key=CONCAT('SUCCESS_FOLLOW_UP:',plan.id,':',DATE_FORMAT(plan.next_follow_up_at,'%Y%m%d%H%i%s%f')))",
      )
      .orderBy('plan.nextFollowUpAt', 'ASC')
      .take(100)
      .getMany();
    for (const row of rows) {
      try {
        await this.get(row.id, row.ownerId);
      } catch (error) {
        if (error instanceof ForbiddenException || error instanceof NotFoundException) continue;
        throw error;
      }
      if (
        await notify(this.db.manager, {
          recipientId: row.ownerId,
          eventKey:
            'SUCCESS_FOLLOW_UP:' +
            row.id +
            ':' +
            row.nextFollowUpAt.toISOString().replace(/\D/g, '') +
            '000',
          kind: 'SUCCESS_FOLLOW_UP',
          title: '客户成功计划需要跟进',
          resourceCode: 'success',
          resourceId: row.id,
        })
      )
        count++;
    }
    return count;
  }
}
