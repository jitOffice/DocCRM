import { JitwordSessionService } from '../jitword/jitword-session.service';
import { AssigneeQueryService } from './assignee-query.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DeliveryHandoverEntity } from './handover.entity';
import { DepartmentEntity } from '../database/entities/department.entity';
import { DepartmentMemberEntity } from '../database/entities/department-member.entity';
import { DeliveryAssigneesDto } from './delivery.dto';
import type { ReassignDeliveryDto } from './delivery.dto';
import { DataSource, EntityManager } from 'typeorm';
import { FinanceService } from '../finance/finance.service';
import { ContractEntity } from '../finance/entities/contract.entity';
import { PermissionService } from '../rbac/permission.service';
import { DataScopeService } from '../rbac/data-scope.service';
import { UserEntity } from '../database/entities/user.entity';
import { OperationLogEntity } from '../database/entities/operation-log.entity';
import { notify } from '../notifications/writer';
import {
  DeliveryProjectEntity as Project,
  DeliveryMilestoneEntity as Milestone,
} from './delivery.entity';
import type {
  CreateDeliveryDto,
  CreateMilestoneDto,
  DeliveryQueryDto,
  DeliveryStateDto,
  MilestoneStateDto,
} from './delivery.dto';
const transitions: Record<string, string[]> = {
  PLANNED: ['ACTIVE', 'CANCELLED'],
  ACTIVE: ['BLOCKED', 'ACCEPTED', 'CANCELLED'],
  BLOCKED: ['ACTIVE', 'CANCELLED'],
  ACCEPTED: [],
  CANCELLED: [],
};
const milestoneTransitions: Record<string, string[]> = {
  TODO: ['IN_PROGRESS', 'BLOCKED', 'CANCELLED'],
  IN_PROGRESS: ['SUBMITTED', 'BLOCKED', 'CANCELLED'],
  BLOCKED: ['IN_PROGRESS', 'CANCELLED'],
  SUBMITTED: ['ACCEPTED', 'IN_PROGRESS', 'BLOCKED'],
  ACCEPTED: [],
  CANCELLED: [],
};
@Injectable()
export class DeliveryService {
  constructor(
    private readonly db: DataSource,
    private readonly jitwordSessions: JitwordSessionService,
    private readonly assigneeQuery: AssigneeQueryService,
    private readonly finance: FinanceService,
    private readonly permissions: PermissionService,
    private readonly scopes: DataScopeService,
  ) {}
  private async permission(action: string, user: string, row?: Project) {
    if (!(await this.permissions.hasPermission(user, 'ops:delivery:' + action)))
      throw new ForbiddenException('没有执行交付操作的权限');
    if (row)
      await this.scopes.assertCanAccess(user, 'delivery', action, {
        resourceId: row.id,
        ownerUserId: row.ownerId,
        departmentId: row.departmentId,
        teamIds: row.teamId ? [row.teamId] : [],
      });
  }
  async query(user: string, m: EntityManager = this.db.manager) {
    await this.permission('read', user);
    const query = m.getRepository(Project).createQueryBuilder('delivery');
    await this.scopes.applyQueryScope(user, 'delivery', 'read', query);
    const contracts = await this.finance.query('contract', user, m);
    let sql = contracts.select(contracts.alias + '.id').getQuery();
    const params: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(contracts.getParameters()).sort(
      (a, b) => b[0].length - a[0].length,
    )) {
      sql = sql
        .replaceAll(':...' + key, ':...delivery_parent_' + key)
        .replace(new RegExp(':' + key + '\\b', 'g'), ':delivery_parent_' + key);
      params['delivery_parent_' + key] = value;
    }
    return query.andWhere('delivery.contractId IN (' + sql + ')', params);
  }
  async get(id: string, user: string, m: EntityManager = this.db.manager) {
    const row = await (
      await this.query(user, m)
    )
      .andWhere('delivery.id=:delivery_id', { delivery_id: id })
      .getOne();
    if (!row) throw new NotFoundException('交付项目不存在或不可访问');
    return row;
  }
  async list(dto: DeliveryQueryDto, user: string) {
    const query = await this.query(user);
    if (dto.contractId)
      query.andWhere('delivery.contractId=:filter_contract', { filter_contract: dto.contractId });
    if (dto.customerId)
      query.andWhere(
        'EXISTS (SELECT 1 FROM contract delivery_customer_contract WHERE delivery_customer_contract.id=delivery.contractId AND delivery_customer_contract.customer_id=:delivery_customer)',
        { delivery_customer: dto.customerId },
      );
    if (dto.q)
      query.andWhere('delivery.name LIKE :delivery_search', {
        delivery_search: '%' + dto.q.trim() + '%',
      });
    if (dto.status)
      query.andWhere('delivery.status=:delivery_status', { delivery_status: dto.status });
    const [items, total] = await query
      .orderBy('delivery.updatedAt', 'DESC')
      .addOrderBy('delivery.id', 'ASC')
      .skip((dto.page - 1) * dto.pageSize)
      .take(dto.pageSize)
      .getManyAndCount();
    return { items, total, page: dto.page, pageSize: dto.pageSize };
  }
  private version(row: { version: number }, expected: number) {
    if (row.version !== expected) throw new ConflictException('交付记录已变化，请刷新后确认');
  }
  private async owner(id: string, m: EntityManager) {
    const user = await m.getRepository(UserEntity).findOneBy({ id, status: 'ACTIVE' });
    if (!user) throw new BadRequestException('交付负责人不存在或已停用');
    return { ownerId: id, departmentId: user.primaryDepartmentId, teamId: null };
  }
  private async audit(
    m: EntityManager,
    user: string,
    project: Project,
    action: string,
    metadata: Record<string, unknown>,
  ) {
    await m.getRepository(OperationLogEntity).save(
      Object.assign(new OperationLogEntity(), {
        userId: user,
        action: 'delivery.' + action,
        resourceType: 'delivery',
        resourceId: project.id,
        result: 'SUCCESS',
        summary: '交付业务操作',
        metadata,
      }),
    );
    if (project.ownerId !== user)
      await notify(m, {
        recipientId: project.ownerId,
        eventKey: 'delivery:' + project.id + ':' + action + ':' + project.version,
        kind: 'DELIVERY_CHANGED',
        title: '负责的交付项目有新进展',
        resourceCode: 'delivery',
        resourceId: project.id,
      });
  }
  async create(dto: CreateDeliveryDto, user: string) {
    return this.db.transaction(async (m) => {
      await this.permission('create', user);
      await this.finance.get('contract', dto.contractId, user);
      const contract = await m
        .getRepository(ContractEntity)
        .findOne({ where: { id: dto.contractId }, lock: { mode: 'pessimistic_write' } });
      if (!contract || contract.status !== 'SIGNED')
        throw new ConflictException('只有已登记签署的合同可以创建交付项目');
      if (dto.dueDate < dto.startDate) throw new BadRequestException('交付截止日不能早于开始日');
      const row = Object.assign(new Project(), dto, await this.owner(dto.ownerId || user, m), {
        status: 'PLANNED',
        version: 1,
        acceptedAt: null,
        acceptanceReference: null,
      });
      await this.permission('create', user, row);
      await this.permission('read', user, row);
      await this.finance.get('contract', row.contractId, row.ownerId);
      await this.permission('read', row.ownerId, row);
      await this.permission('update', row.ownerId, row);
      await m.getRepository(Project).save(row);
      await this.audit(m, user, row, 'created', { contractId: dto.contractId });
      return row;
    });
  }
  private async lock(id: string, user: string, m: EntityManager, action = 'update') {
    await this.get(id, user, m);
    const row = await m
      .getRepository(Project)
      .findOneOrFail({ where: { id }, lock: { mode: 'pessimistic_write' } });
    await this.permission(action, user, row);
    const contract = await this.finance.get('contract', row.contractId, user);
    if (contract.status !== 'SIGNED') throw new ConflictException('合同当前状态不允许更新交付');
    return row;
  }
  async changeState(id: string, dto: DeliveryStateDto, user: string) {
    const result = await this.db.transaction(async (m) => {
      const row = await this.lock(id, user, m, dto.status === 'ACCEPTED' ? 'accept' : 'update');
      this.version(row, dto.expectedVersion);
      if (!transitions[row.status]?.includes(dto.status))
        throw new ConflictException('不允许此交付状态流转');
      if (dto.status === 'ACCEPTED') {
        const milestones = await m.getRepository(Milestone).findBy({ projectId: id });
        const active = milestones.filter((item) => item.status !== 'CANCELLED');
        if (!active.length || active.some((item) => item.status !== 'ACCEPTED'))
          throw new ConflictException('所有有效交付任务需先验收通过');
        if (!dto.acceptanceReference?.trim())
          throw new BadRequestException('请登记真实验收材料编号');
        row.acceptanceReference = dto.acceptanceReference.trim();
        row.acceptedAt = new Date();
      }
      const previous = row.status;
      row.status = dto.status;
      row.version++;
      await m.getRepository(Project).save(row);
      await this.audit(m, user, row, 'state_changed', {
        previous,
        status: row.status,
        reason: dto.reason,
        acceptanceReference: row.acceptanceReference,
      });
      return row;
    });
    await this.jitwordSessions.revokeForBusiness('delivery', id, 'BUSINESS_STATE_OR_SCOPE_CHANGED');
    return result;
  }
  async milestones(id: string, user: string) {
    await this.get(id, user);
    const items = await this.db
      .getRepository(Milestone)
      .find({ where: { projectId: id }, order: { createdAt: 'ASC', id: 'ASC' } });
    const active = items.filter((item) => item.status !== 'CANCELLED');
    return {
      items,
      progress: active.length
        ? Math.floor(active.reduce((sum, item) => sum + item.progress, 0) / active.length)
        : 0,
    };
  }
  async getMilestone(id: string, user: string) {
    const row = await this.db.getRepository(Milestone).findOneBy({ id });
    if (!row) throw new NotFoundException('交付任务不存在');
    await this.get(row.projectId, user);
    return row;
  }
  async addMilestone(id: string, dto: CreateMilestoneDto, user: string) {
    return this.db.transaction(async (m) => {
      const project = await this.lock(id, user, m);
      this.version(project, dto.expectedProjectVersion);
      if (['ACCEPTED', 'CANCELLED'].includes(project.status))
        throw new ConflictException('已关闭交付不能添加任务');
      if (dto.dueDate < project.startDate || dto.dueDate > project.dueDate)
        throw new BadRequestException('任务截止日必须在交付计划日期范围内');
      const row = Object.assign(
        new Milestone(),
        { projectId: id, name: dto.name, dueDate: dto.dueDate },
        await this.owner(dto.ownerId || project.ownerId, m),
        { status: 'TODO', progress: 0, version: 1, issue: null, acceptanceReference: null },
      );
      await m.getRepository(Milestone).save(row);
      project.version++;
      await m.getRepository(Project).save(project);
      await this.audit(m, user, project, 'milestone_created', {
        milestoneId: row.id,
        ownerId: row.ownerId,
      });
      return row;
    });
  }
  async changeMilestone(projectId: string, id: string, dto: MilestoneStateDto, user: string) {
    return this.db.transaction(async (m) => {
      const project = await this.lock(
        projectId,
        user,
        m,
        dto.status === 'ACCEPTED' ? 'accept' : 'update',
      );
      if (!['ACTIVE', 'BLOCKED'].includes(project.status))
        throw new ConflictException('请先启动交付项目');
      const row = await m
        .getRepository(Milestone)
        .findOne({ where: { id, projectId }, lock: { mode: 'pessimistic_write' } });
      if (!row) throw new NotFoundException('交付任务不存在');
      this.version(row, dto.expectedVersion);
      if (!milestoneTransitions[row.status]?.includes(dto.status))
        throw new ConflictException('不允许此交付任务状态流转');
      if (['SUBMITTED', 'ACCEPTED'].includes(dto.status) && dto.progress !== 100)
        throw new BadRequestException('提交验收前任务进度必须为 100%');
      if (dto.status === 'ACCEPTED' && !dto.acceptanceReference?.trim())
        throw new BadRequestException('请登记任务验收材料编号');
      const previous = row.status;
      row.status = dto.status;
      row.progress = dto.progress;
      row.issue = dto.status === 'BLOCKED' ? dto.reason : null;
      row.acceptanceReference = dto.acceptanceReference || row.acceptanceReference;
      row.version++;
      await m.getRepository(Milestone).save(row);
      project.version++;
      await m.getRepository(Project).save(project);
      await this.audit(m, user, project, 'milestone_changed', {
        milestoneId: id,
        previous,
        status: row.status,
        progress: row.progress,
        reason: dto.reason,
      });
      return row;
    });
  }
  private async recipient(
    id: string,
    departmentId: string,
    teamId: string | null,
    m: EntityManager,
  ) {
    const user = await m.getRepository(UserEntity).findOneBy({ id, status: 'ACTIVE' });
    if (!user) throw new BadRequestException('新负责人不存在或已停用');
    const department = await m
      .getRepository(DepartmentEntity)
      .findOneBy({ id: departmentId, status: 'ACTIVE' });
    if (!department || department.type === 'TEAM')
      throw new BadRequestException('目标部门无效或已停用');
    if (
      user.primaryDepartmentId !== departmentId &&
      !(await m.getRepository(DepartmentMemberEntity).findOneBy({ userId: id, departmentId }))
    )
      throw new BadRequestException('新负责人不属于目标部门');
    if (teamId) {
      const team = await m
        .getRepository(DepartmentEntity)
        .findOneBy({ id: teamId, status: 'ACTIVE', type: 'TEAM' });
      if (
        !team ||
        team.parentId !== departmentId ||
        !(await m
          .getRepository(DepartmentMemberEntity)
          .findOneBy({ userId: id, departmentId: teamId }))
      )
        throw new BadRequestException('目标团队无效或负责人不属于该团队');
    }
    return {
      ownerId: id,
      departmentId,
      teamId,
      name: user.displayName,
      departmentName: department.name,
    };
  }
  private async targetAccess(project: Project, user: string, actor: string) {
    await this.permission('update', actor, project);
    await this.finance.get('contract', project.contractId, user);
    await this.permission('read', user, project);
    await this.permission('update', user, project);
  }

  async assignees(
    id: string,
    user: string,
    dto: DeliveryAssigneesDto = new DeliveryAssigneesDto(),
  ) {
    const project = await this.get(id, user);
    await this.permission('reassign', user);
    await this.permission('update', user, project);
    return this.assigneeQuery.list('delivery', project, user, dto);
  }
  async handovers(id: string, user: string) {
    await this.get(id, user);
    return {
      items: await this.db
        .getRepository(DeliveryHandoverEntity)
        .find({ where: { projectId: id }, order: { version: 'DESC' } }),
    };
  }
  async reassign(id: string, dto: ReassignDeliveryDto, user: string) {
    const result = await this.db.transaction('READ COMMITTED', async (m) => {
      await this.permission('reassign', user);
      const row = await this.lock(id, user, m);
      this.version(row, dto.expectedVersion);
      if (['ACCEPTED', 'CANCELLED'].includes(row.status))
        throw new ConflictException('已关闭项目不能改派');
      if (dto.reason.trim().length < 2) throw new BadRequestException('请填写改派原因');
      const next = await this.recipient(dto.ownerId, dto.departmentId, dto.teamId || null, m);
      if (
        row.ownerId === next.ownerId &&
        row.departmentId === next.departmentId &&
        row.teamId === next.teamId
      )
        throw new ConflictException('负责人与归属没有变化');
      await this.targetAccess(Object.assign(new Project(), row, next), dto.ownerId, user);
      const previousUser = await m.getRepository(UserEntity).findOneBy({ id: row.ownerId });
      const previousDepartment = row.departmentId
        ? await m.getRepository(DepartmentEntity).findOneBy({ id: row.departmentId })
        : null;
      const previousOwner = {
        ownerId: row.ownerId,
        departmentId: row.departmentId,
        teamId: row.teamId,
        name: previousUser?.displayName,
        departmentName: previousDepartment?.name,
      };
      Object.assign(row, {
        ownerId: next.ownerId,
        departmentId: next.departmentId,
        teamId: next.teamId,
        version: row.version + 1,
      });
      await m.getRepository(Project).save(row);
      const recipients = new Set([String(previousOwner.ownerId), row.ownerId, user]);
      const department = await m
        .getRepository(DepartmentEntity)
        .findOneBy({ id: next.departmentId });
      if (department?.leaderId) recipients.add(department.leaderId);
      const notifications: Array<{ recipientId: string; status: string }> = [];
      for (const recipientId of recipients) {
        await notify(m, {
          recipientId,
          eventKey: 'delivery:handover:' + id + ':' + row.version,
          kind: 'DELIVERY_REASSIGNED',
          title: '交付负责人交接已登记，请查看授权项目',
        });
        notifications.push({ recipientId, status: 'RECORDED' });
      }
      const handover = Object.assign(new DeliveryHandoverEntity(), {
        projectId: id,
        version: row.version,
        actorId: user,
        reason: dto.reason.trim(),
        previousOwner,
        nextOwner: next,
        notifications,
      });
      await m.getRepository(DeliveryHandoverEntity).save(handover);
      await this.audit(m, user, row, 'reassigned', {
        handoverId: handover.id,
        previousOwner,
        nextOwner: next,
        reason: dto.reason.trim(),
        notifications,
      });
      return row;
    });
    await this.jitwordSessions.revokeForBusiness('delivery', id, 'BUSINESS_STATE_OR_SCOPE_CHANGED');
    return result;
  }
  async history(id: string, user: string) {
    await this.get(id, user);
    return {
      items: await this.db.getRepository(OperationLogEntity).find({
        where: { resourceType: 'delivery', resourceId: id },
        order: { createdAt: 'DESC' },
        take: 100,
      }),
    };
  }
}
