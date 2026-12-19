import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { FinanceService } from './finance.service';
import { ContractAmendmentEntity as Amendment } from './amendment.entity';
import { ContractEntity } from './entities/contract.entity';
import { ContractRevisionEntity } from './entities/contract_revision.entity';
import { OperationLogEntity } from '../database/entities/operation-log.entity';
import { PermissionService } from '../rbac/permission.service';
import { DataScopeService } from '../rbac/data-scope.service';
import { notify } from '../notifications/writer';
import { writeGraphEvent } from '../graph/graph-outbox.subscriber';
import { scaled, money } from './decimal';
import { SaveAmendmentDto } from './amendment.dto';
import { FinanceListDto } from './finance.dto';
const fields = [
  'name',
  'amount',
  'signDate',
  'effectiveDate',
  'expiryDate',
  'archiveReference',
  'description',
];
@Injectable()
export class ContractAmendmentsService {
  constructor(
    private readonly db: DataSource,
    private readonly finance: FinanceService,
    private readonly permissions: PermissionService,
    private readonly scopes: DataScopeService,
  ) {}
  async query(user: string, m = this.db.manager) {
    const parent = await this.finance.query('contract', user, m);
    let sql = parent.select('record.id').getQuery();
    const params: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(parent.getParameters()).sort(
      (a, b) => b[0].length - a[0].length,
    )) {
      sql = sql
        .replaceAll(':...' + k, ':...am_' + k)
        .replace(new RegExp(':' + k + '\\b', 'g'), ':am_' + k);
      params['am_' + k] = v;
    }
    return m
      .getRepository(Amendment)
      .createQueryBuilder('amendment')
      .where('amendment.contractId IN (' + sql + ')', params);
  }
  async get(id: string, user: string, m = this.db.manager) {
    const row = await (
      await this.query(user, m)
    )
      .andWhere('amendment.id=:am_id', { am_id: id })
      .getOne();
    if (!row) throw new NotFoundException('合同变更申请不存在或不可访问');
    return row;
  }
  async list(contractId: string, user: string, q: FinanceListDto) {
    await this.finance.get('contract', contractId, user);
    const [items, total] = await (
      await this.query(user)
    )
      .andWhere('amendment.contractId=:cid', { cid: contractId })
      .orderBy('amendment.createdAt', 'DESC')
      .skip((q.page - 1) * q.pageSize)
      .take(q.pageSize)
      .getManyAndCount();
    return { items, total, page: q.page, pageSize: q.pageSize };
  }
  private async permit(user: string, row: ContractEntity, action = 'amend') {
    if (!(await this.permissions.hasPermission(user, 'crm:contract:' + action)))
      throw new ForbiddenException('没有合同变更操作权限');
    await this.scopes.assertCanAccess(user, 'contract', 'update', {
      resourceId: row.id,
      ownerUserId: row.ownerId,
      departmentId: row.departmentId,
      teamIds: row.teamId ? [row.teamId] : [],
    });
  }
  private async contract(id: string, user: string, m: EntityManager, action = 'amend') {
    await this.finance.get('contract', id, user);
    const row = await m
      .getRepository(ContractEntity)
      .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!row) throw new NotFoundException('合同不存在');
    await this.permit(user, row, action);
    if (!['SIGNED', 'COMPLETED'].includes(row.status))
      throw new ConflictException('只有已签署或已归档完成的合同可申请变更');
    return row;
  }
  private proposal(original: Record<string, unknown>, input: Record<string, unknown>) {
    if (Object.keys(input).some((k) => !fields.includes(k)))
      throw new BadRequestException('变更包含不允许修改的字段');
    const proposed: Record<string, unknown> = {};
    for (const k of fields)
      if (Object.hasOwn(input, k)) {
        let v = input[k];
        if (['name', 'amount'].includes(k) && v == null)
          throw new BadRequestException('合同名称和金额不能为空');
        if (k === 'amount') v = money(scaled(String(v), 2));
        if (k === 'name' && !String(v).trim()) throw new BadRequestException('合同名称不能为空');
        proposed[k] = v;
      }
    const after = { ...original, ...proposed };
    if (
      after.effectiveDate &&
      after.expiryDate &&
      String(after.expiryDate) < String(after.effectiveDate)
    )
      throw new BadRequestException('到期日不能早于生效日');
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    if (
      !after.signDate ||
      String(after.signDate) > today ||
      !String(after.archiveReference ?? '').trim()
    )
      throw new BadRequestException('正式合同必须保留真实签署日期及原件档案编号');
    const differences = Object.entries(proposed)
      .filter(([k, v]) => JSON.stringify(original[k] ?? null) !== JSON.stringify(v ?? null))
      .map(([field, after]) => ({ field, before: original[field] ?? null, after }));
    if (!differences.length) throw new BadRequestException('没有需要变更的合同字段');
    return { proposed, differences };
  }
  private async log(
    m: EntityManager,
    row: Amendment,
    user: string,
    action: string,
    extra: Record<string, unknown> = {},
  ) {
    await m.getRepository(OperationLogEntity).save(
      Object.assign(new OperationLogEntity(), {
        userId: user,
        action: 'contract_amendment.' + action,
        resourceType: 'contract',
        resourceId: row.contractId,
        result: 'SUCCESS',
        summary: '合同变更' + action,
        metadata: {
          amendmentId: row.id,
          baseVersion: row.baseVersion,
          version: row.version,
          approvalInstanceId: row.approvalInstanceId,
          ...extra,
        },
      }),
    );
  }
  async save(contractId: string, dto: SaveAmendmentDto, user: string, id?: string) {
    return this.db.transaction('READ COMMITTED', async (m) => {
      const contract = await this.contract(contractId, user, m);
      let row: Amendment;
      if (id) {
        const existing = await this.get(id, user, m);
        if (existing.contractId !== contractId) throw new NotFoundException('变更申请不属于该合同');
        row = await m
          .getRepository(Amendment)
          .findOneOrFail({ where: { id, contractId }, lock: { mode: 'pessimistic_write' } });
        if (row.applicantId !== user) throw new ForbiddenException('只有申请人可以编辑变更草稿');
        if (
          row.version !== dto.expectedVersion ||
          row.appliedAt ||
          !['DRAFT', 'REJECTED', 'WITHDRAWN'].includes(row.approvalStatus)
        )
          throw new ConflictException('申请版本或状态已变化');
        if (contract.version !== row.baseVersion)
          throw new ConflictException('原合同版本已变化，请重新发起申请');
        row.version++;
      } else {
        if (contract.version !== dto.expectedVersion)
          throw new ConflictException('合同版本已变化，请刷新');
        row = Object.assign(new Amendment(), {
          contractId,
          customerId: contract.customerId,
          baseVersion: contract.version,
          originalSnapshot: JSON.parse(JSON.stringify(contract)),
          applicantId: user,
          ownerId: contract.ownerId,
          departmentId: contract.departmentId,
          teamId: contract.teamId,
          version: 1,
          approvalInstanceId: null,
          appliedAt: null,
          appliedBy: null,
          appliedVersion: null,
        });
      }
      Object.assign(
        row,
        this.proposal(row.originalSnapshot, dto.proposed as Record<string, unknown>),
        {
          name: [...('变更 · ' + contract.name)].slice(0, 191).join(''),
          reason: dto.reason.trim(),
          approvalStatus: 'DRAFT',
        },
      );
      if (row.reason.length < 2) throw new BadRequestException('请填写变更原因');
      await m.getRepository(Amendment).save(row);
      await this.log(m, row, user, id ? 'updated' : 'created');
      return row;
    });
  }
  async beginApproval(m: EntityManager, id: string, user: string, version: number) {
    const initial = await this.get(id, user, m);
    const contract = await this.contract(initial.contractId, user, m);
    const row = await m
      .getRepository(Amendment)
      .findOneOrFail({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (row.applicantId !== user) throw new ForbiddenException('只有申请人可以提交变更');
    if (
      row.version !== version ||
      row.baseVersion !== contract.version ||
      row.appliedAt ||
      !['DRAFT', 'REJECTED', 'WITHDRAWN'].includes(row.approvalStatus)
    )
      throw new ConflictException('申请或合同版本已变化，请刷新核查');
    return row;
  }
  async validateApproval(m: EntityManager, id: string, instanceId: string, version: number) {
    const row = await m
      .getRepository(Amendment)
      .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (
      !row ||
      row.version !== version ||
      row.approvalInstanceId !== instanceId ||
      row.approvalStatus !== 'PENDING' ||
      row.appliedAt
    )
      throw new ConflictException('合同变更申请或审批状态已变化');
    return row;
  }
  async applyApproval(
    m: EntityManager,
    id: string,
    instanceId: string,
    version: number,
    status: string,
    reason: string,
    user: string,
  ) {
    const row =
      status === 'PENDING'
        ? await m.getRepository(Amendment).findOneByOrFail({ id })
        : await this.validateApproval(m, id, instanceId, version);
    row.approvalStatus = status;
    row.approvalInstanceId = instanceId;
    row.approvalReason = reason.trim() || null;
    await m.getRepository(Amendment).save(row);
    await this.log(m, row, user, 'approval_changed', { status, reason });
    return row;
  }
  async apply(id: string, version: number, user: string) {
    return this.db.transaction('READ COMMITTED', async (m) => {
      const initial = await this.get(id, user, m);
      const contract = await this.contract(initial.contractId, user, m, 'apply-amendment');
      const row = await m
        .getRepository(Amendment)
        .findOneOrFail({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (row.version !== version) throw new ConflictException('申请版本已变化');
      if (row.appliedAt) return row;
      if (row.approvalStatus !== 'APPROVED' || !row.approvalInstanceId)
        throw new ConflictException('变更审批通过后才能应用');
      const approvals = await m.query(
        "SELECT id FROM approval_instance WHERE id=? AND business_type='contract_amendment' AND business_id=? AND business_version=? AND status='APPROVED'",
        [row.approvalInstanceId, row.id, row.version],
      );
      if (!approvals.length) throw new ConflictException('审批与申请版本不一致');
      if (contract.version !== row.baseVersion)
        throw new ConflictException('原合同已被修改，请基于最新版本重新申请');
      const amount = String(row.proposed.amount ?? contract.amount);
      const [totals] = await m.query(
        "SELECT COALESCE(SUM(amount),0) allocated,COALESCE(SUM(received_amount),0) received FROM payment_plan WHERE contract_id=? AND deleted_at IS NULL AND status<>'CANCELLED'",
        [contract.id],
      );
      if (
        scaled(amount, 2) < scaled(String(totals.allocated), 2) ||
        scaled(amount, 2) < scaled(String(totals.received), 2)
      )
        throw new ConflictException('变更金额不能低于有效应收计划及已收金额，请先由财务核查');
      if (contract.status === 'COMPLETED' && scaled(amount, 2) !== scaled(contract.amount, 2))
        throw new ConflictException('已结清合同不允许调整金额');
      const revisions = m.getRepository(ContractRevisionEntity);
      if (!(await revisions.findOneBy({ contractId: contract.id, version: contract.version })))
        throw new ConflictException('原合同历史版本缺失，不能应用变更');
      const before = JSON.parse(JSON.stringify(contract));
      const next = { ...contract, ...row.proposed, version: contract.version + 1 };
      const changed = await m
        .getRepository(ContractEntity)
        .update(
          { id: contract.id, version: row.baseVersion },
          Object.fromEntries([...Object.entries(row.proposed), ['version', next.version]]),
        );
      if (changed.affected !== 1) throw new ConflictException('合同发生并发修改，请刷新');
      await revisions.save(
        Object.assign(new ContractRevisionEntity(), {
          contractId: contract.id,
          ownerId: contract.ownerId,
          departmentId: contract.departmentId,
          teamId: contract.teamId,
          version: next.version,
          actorId: user,
          snapshot: { ...next, amendmentId: row.id, amendmentApprovalId: row.approvalInstanceId },
        }),
      );
      row.appliedBy = user;
      row.appliedAt = new Date();
      row.appliedVersion = next.version;
      await m.getRepository(Amendment).save(row);
      await this.log(m, row, user, 'applied', {
        before,
        after: next,
        differences: row.differences,
        appliedAt: row.appliedAt,
      });
      await writeGraphEvent(m, 'contract', contract.id);
      for (const recipientId of new Set([row.applicantId, contract.ownerId]))
        await notify(m, {
          recipientId,
          eventKey: 'amendment:applied:' + id,
          kind: 'CONTRACT_AMENDED',
          title: '合同变更已正式应用',
          resourceCode: 'contract',
          resourceId: contract.id,
        });
      return row;
    });
  }
}
