import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager, In } from 'typeorm';
import { ContractAmendmentsService } from '../finance/amendment.service';
import { FinanceService } from '../finance/finance.service';
import { CrmService } from '../crm/crm.service';
import { PermissionService } from '../rbac/permission.service';
import { UserEntity } from '../database/entities/user.entity';
import { RoleEntity } from '../database/entities/role.entity';
import { UserRoleEntity } from '../database/entities/user-role.entity';
import { DepartmentEntity } from '../database/entities/department.entity';
import { OperationLogEntity } from '../database/entities/operation-log.entity';
import { TraceContextService } from '../common/utils/trace-context.service';
import { notify } from '../notifications/writer';
import {
  ApprovalTemplateEntity as Template,
  ApprovalTemplateNodeEntity as Node,
  ApprovalInstanceEntity as Instance,
  ApprovalTaskEntity as Task,
  ApprovalActionEntity as Action,
  type ResolvedNode,
  type ApprovalStatus,
  type BusinessType,
} from './approval.entities';
import {
  ApprovalListDto,
  SaveTemplateDto,
  SubmitApprovalDto,
  ApprovalDecisionDto,
} from './approval.dto';
import { assertPending, nodeCompleted, requireSupportedBusiness } from './approval-policy';
const notificationTitle = (value: string) => [...value].slice(0, 191).join('');

@Injectable()
export class ApprovalsService {
  constructor(
    private readonly db: DataSource,
    private readonly finance: FinanceService,
    private readonly amendments: ContractAmendmentsService,
    private readonly crm: CrmService,
    private readonly permissions: PermissionService,
    private readonly trace: TraceContextService,
  ) {}
  private async permission(user: string, suffix: string) {
    if (!(await this.permissions.hasPermission(user, 'approval:' + suffix)))
      throw new ForbiddenException('没有执行此审批操作的权限');
    const active = await this.db
      .getRepository(UserEntity)
      .findOneBy({ id: user, status: 'ACTIVE' });
    if (!active) throw new ForbiddenException('当前用户已停用');
    return active;
  }
  private async log(
    m: EntityManager,
    actor: string,
    id: string,
    action: string,
    metadata: Record<string, unknown>,
  ) {
    await m.getRepository(OperationLogEntity).save(
      m.getRepository(OperationLogEntity).create({
        userId: actor,
        action: 'approval.' + action,
        resourceType: 'approval',
        resourceId: id,
        result: 'SUCCESS',
        summary: '业务审批操作',
        traceId: this.trace.getTraceId(),
        metadata,
      }),
    );
  }
  private async resolved(
    nodes: SaveTemplateDto['nodes'],
    m: EntityManager,
  ): Promise<ResolvedNode[]> {
    if (!nodes.length || nodes.length > 20)
      throw new BadRequestException('审批流程需配置 1 至 20 个节点');
    const result: ResolvedNode[] = [];
    for (const [position, n] of nodes.entries()) {
      if (
        !n.name.trim() ||
        !['ANY', 'ALL'].includes(n.rule) ||
        !['USER', 'ROLE'].includes(n.approverType) ||
        !n.approverIds.length
      )
        throw new BadRequestException('请完整配置节点名称、审批人和审批规则');
      let ids = n.approverIds;
      if (n.approverType === 'ROLE') {
        const roles = await m.getRepository(RoleEntity).findBy({ id: In(ids), status: 'ACTIVE' });
        if (roles.length !== ids.length) throw new BadRequestException('所选角色不存在或已停用');
        ids = [
          ...new Set(
            (await m.getRepository(UserRoleEntity).findBy({ roleId: In(ids) })).map(
              (r) => r.userId,
            ),
          ),
        ];
      }
      const users = ids.length
        ? await m.getRepository(UserEntity).find({
            where: { id: In(ids), status: 'ACTIVE' },
            select: { id: true, displayName: true },
          })
        : [];
      if (!users.length || (n.approverType === 'USER' && users.length !== ids.length))
        throw new BadRequestException('节点没有有效审批人，或所选用户已停用');
      if (users.length > 100)
        throw new BadRequestException('单节点审批人不能超过 100 人，请缩小角色范围');
      for (const user of users)
        if (
          !(await this.permissions.hasAllPermissions(user.id, [
            'approval:approve',
            'approval:reject',
            'approval:detail:read',
          ]))
        )
          throw new BadRequestException('审批人缺少审批权限，请先配置角色授权');
      result.push({
        name: n.name.trim(),
        approverType: n.approverType,
        approverIds: [...n.approverIds],
        rule: n.rule,
        position,
        users: users.map((u) => ({ id: u.id, name: u.displayName })),
      });
    }
    return result;
  }
  private async template(m: EntityManager, id: string) {
    const row = await m.getRepository(Template).findOneBy({ id });
    if (!row) throw new NotFoundException('审批模板不存在');
    const nodes = await m
      .getRepository(Node)
      .find({ where: { templateId: id }, order: { position: 'ASC' } });
    return { ...row, nodes };
  }
  async templates(user: string, q: ApprovalListDto, available = false) {
    await this.permission(user, available ? 'submit' : 'template:read');
    const b = this.db.getRepository(Template).createQueryBuilder('t');
    if (available) b.where('t.status=:published', { published: 'PUBLISHED' });
    if (q.businessType) b.andWhere('t.businessType=:type', { type: q.businessType });
    const [rows, total] = await b
      .orderBy('t.createdAt', 'DESC')
      .addOrderBy('t.version', 'DESC')
      .skip((q.page - 1) * q.pageSize)
      .take(q.pageSize)
      .getManyAndCount();
    return {
      items: await Promise.all(rows.map((r) => this.template(this.db.manager, r.id))),
      total,
      page: q.page,
      pageSize: q.pageSize,
      totalPages: Math.ceil(total / q.pageSize),
    };
  }
  async getTemplate(id: string, user: string) {
    await this.permission(user, 'template:read');
    return this.template(this.db.manager, id);
  }
  async choices(user: string) {
    await this.permission(user, 'template:read');
    return {
      users: await this.db.getRepository(UserEntity).find({
        where: { status: 'ACTIVE' },
        select: { id: true, displayName: true },
        order: { displayName: 'ASC' },
      }),
      roles: await this.db.getRepository(RoleEntity).find({
        where: { status: 'ACTIVE' },
        select: { id: true, name: true },
        order: { name: 'ASC' },
      }),
    };
  }
  async saveTemplate(user: string, dto: SaveTemplateDto, id?: string) {
    await this.permission(user, id ? 'template:update' : 'template:create');
    if (!dto.name.trim()) throw new BadRequestException('请输入模板名称');
    return this.db.transaction('READ COMMITTED', async (m) => {
      await this.resolved(dto.nodes, m);
      let old: Awaited<ReturnType<ApprovalsService['template']>> | null = null;
      if (id) {
        old = await this.template(m, id);
        await m.getRepository(Template).findOneOrFail({
          where: { familyId: old.familyId, version: 1 },
          lock: { mode: 'pessimistic_write' },
        });
        old = await this.template(m, id);
        if (
          !dto.expectedUpdatedAt ||
          new Date(dto.expectedUpdatedAt).getTime() !== old.updatedAt.getTime()
        )
          throw new ConflictException('模板已变化，请刷新后重新编辑');
        if (dto.businessType !== old.businessType)
          throw new BadRequestException('模板业务类型不能更改，请创建新模板');
        const latest = await m
          .getRepository(Template)
          .findOne({ where: { familyId: old.familyId }, order: { version: 'DESC' } });
        if (latest?.id !== old.id) throw new ConflictException('已有更新版本，请编辑最新版本');
      }
      const newId = randomUUID();
      const row = m.getRepository(Template).create({
        id: old?.status === 'DRAFT' ? old.id : newId,
        familyId: old?.familyId ?? newId,
        version: old ? old.version + (old.status === 'DRAFT' ? 0 : 1) : 1,
        name: dto.name.trim(),
        businessType: dto.businessType,
        description: dto.description,
        status: 'DRAFT',
        createdBy: old?.createdBy ?? user,
      });
      await m.getRepository(Template).save(row);
      if (old?.status === 'DRAFT') await m.getRepository(Node).delete({ templateId: row.id });
      for (const [position, n] of dto.nodes.entries())
        await m.getRepository(Node).save(
          m.getRepository(Node).create({
            templateId: row.id,
            position,
            name: n.name.trim(),
            approverType: n.approverType,
            approverIds: n.approverIds,
            rule: n.rule,
          }),
        );
      await this.log(m, user, row.id, old ? 'template_updated' : 'template_created', {
        version: row.version,
        previousTemplateId: old?.id ?? null,
      });
      return this.template(m, row.id);
    });
  }
  async templateStatus(id: string, user: string, publish: boolean) {
    await this.permission(user, publish ? 'template:publish' : 'template:disable');
    return this.db.transaction('READ COMMITTED', async (m) => {
      const initial = await this.template(m, id);
      await m.getRepository(Template).findOneOrFail({
        where: { familyId: initial.familyId, version: 1 },
        lock: { mode: 'pessimistic_write' },
      });
      const row = await this.template(m, id);
      if (publish) {
        if (row.status !== 'DRAFT') throw new ConflictException('只有草稿模板可以发布');
        await this.resolved(row.nodes, m);
        await m
          .getRepository(Template)
          .update({ familyId: row.familyId, status: 'PUBLISHED' }, { status: 'DISABLED' });
      } else if (row.status !== 'PUBLISHED') throw new ConflictException('只有已发布模板可以停用');
      await m.getRepository(Template).update(id, { status: publish ? 'PUBLISHED' : 'DISABLED' });
      await this.log(m, user, id, publish ? 'template_published' : 'template_disabled', {
        before: row.status,
        after: publish ? 'PUBLISHED' : 'DISABLED',
        version: row.version,
      });
      return this.template(m, id);
    });
  }
  /**
   * Approval visibility is granted by participation in the workflow, not by access to the
   * linked CRM customer. The instance contains an immutable approval snapshot; live quote,
   * contract and customer endpoints continue to enforce their own permissions and data scopes.
   * This query is also used by the notification center, so an assigned approver can see the
   * task and its notice without receiving broader CRM record access.
   */
  async accessQuery(user: string, m = this.db.manager) {
    return m
      .getRepository(Instance)
      .createQueryBuilder('i')
      .where(
        '(i.applicantId=:reader OR EXISTS(SELECT 1 FROM approval_task p WHERE p.instance_id=i.id AND p.approver_id=:reader))',
        { reader: user },
      );
  }
  async list(user: string, kind: 'inbox' | 'initiated' | 'processed', q: ApprovalListDto) {
    await this.permission(user, kind + ':read');
    const b = await this.accessQuery(user);
    if (kind === 'initiated') b.andWhere('i.applicantId=:reader');
    else
      b.andWhere(
        `EXISTS(SELECT 1 FROM approval_task mine WHERE mine.instance_id=i.id AND mine.approver_id=:reader AND ${kind === 'inbox' ? "mine.status='PENDING' AND mine.node_position=i.current_node AND i.status='PENDING'" : "mine.status IN ('APPROVED','REJECTED')"})`,
      );
    if (q.status) b.andWhere('i.status=:status', { status: q.status });
    if (q.businessType) b.andWhere('i.businessType=:type', { type: q.businessType });
    if (q.businessId) b.andWhere('i.businessId=:businessId', { businessId: q.businessId });
    const [items, total] = await b
      .orderBy('i.createdAt', 'DESC')
      .addOrderBy('i.id', 'ASC')
      .skip((q.page - 1) * q.pageSize)
      .take(q.pageSize)
      .getManyAndCount();
    return {
      items: await Promise.all(
        items.map(async (i) => {
          const tasks = await this.db.getRepository(Task).find({
            where: { instanceId: i.id },
            order: { nodePosition: 'ASC', createdAt: 'ASC' },
          });
          const { snapshot: _snapshot, workflow, ...summary } = i;
          return {
            ...summary,
            currentNodeName: workflow[i.currentNode]?.name ?? '已结束',
            currentApprovers: tasks
              .filter((t) => t.status === 'PENDING')
              .map((t) => t.approverName),
            myTasks: tasks.filter((t) => t.approverId === user),
          };
        }),
      ),
      total,
      page: q.page,
      pageSize: q.pageSize,
      totalPages: Math.ceil(total / q.pageSize),
    };
  }
  private async canRead(id: string, user: string, m = this.db.manager) {
    if (!(await (await this.accessQuery(user, m)).andWhere('i.id=:id', { id }).getOne()))
      throw new NotFoundException('审批不存在或无权查看');
  }
  async detail(id: string, user: string) {
    await this.permission(user, 'detail:read');
    await this.canRead(id, user);
    return this.db.transaction('REPEATABLE READ', async (m) => {
      const instance = await m.getRepository(Instance).findOneByOrFail({ id });
      const tasks = await m
        .getRepository(Task)
        .find({ where: { instanceId: id }, order: { nodePosition: 'ASC', createdAt: 'ASC' } });
      const active = await m.getRepository(UserEntity).find({
        where: { id: In(tasks.map((t) => t.approverId)), status: 'ACTIVE' },
        select: { id: true },
      });
      return {
        ...instance,
        tasks: tasks.map((t) => ({
          ...t,
          approverActive: active.some((u) => u.id === t.approverId),
        })),
        actions: await m
          .getRepository(Action)
          .find({ where: { instanceId: id }, order: { createdAt: 'ASC', id: 'ASC' } }),
      };
    });
  }
  private async action(
    m: EntityManager,
    i: Instance,
    user: string,
    action: string,
    before: ApprovalStatus,
    opinion: string,
    nodePosition = i.currentNode,
  ) {
    const actor = await m.getRepository(UserEntity).findOneByOrFail({ id: user });
    await m.getRepository(Action).save(
      m.getRepository(Action).create({
        instanceId: i.id,
        actorId: user,
        actorName: actor.displayName,
        action,
        beforeStatus: before,
        afterStatus: i.status,
        nodePosition,
        opinion,
      }),
    );
    await this.log(m, user, i.id, action.toLowerCase(), {
      beforeStatus: before,
      afterStatus: i.status,
      opinion,
      node: nodePosition,
    });
  }
  private async taskNotice(m: EntityManager, i: Instance, t: Task) {
    await notify(m, {
      recipientId: t.approverId,
      eventKey: 'approval:task:' + t.id,
      kind: i.currentNode === 0 ? 'APPROVAL_TASK' : 'APPROVAL_NEXT_NODE',
      title: notificationTitle('待审批：' + i.title),
      resourceCode: 'approval',
      resourceId: i.id,
    });
  }
  private async enter(m: EntityManager, i: Instance) {
    const node = i.workflow[i.currentNode];
    for (const u of node.users) {
      const task = await m.getRepository(Task).save(
        m.getRepository(Task).create({
          instanceId: i.id,
          nodePosition: i.currentNode,
          approverId: u.id,
          approverName: u.name,
          status: 'PENDING',
          opinion: null,
          processedAt: null,
        }),
      );
      await this.taskNotice(m, i, task);
    }
  }
  private beginApproval(
    m: EntityManager,
    type: BusinessType,
    id: string,
    user: string,
    version: number,
  ) {
    return type === 'contract_amendment'
      ? this.amendments.beginApproval(m, id, user, version)
      : this.finance.beginApproval(m, type, id, user, version);
  }
  private validateApproval(
    m: EntityManager,
    type: BusinessType,
    id: string,
    instance: string,
    version: number,
  ) {
    return type === 'contract_amendment'
      ? this.amendments.validateApproval(m, id, instance, version)
      : this.finance.validateApproval(m, type, id, instance, version);
  }
  private applyApproval(
    m: EntityManager,
    type: BusinessType,
    id: string,
    instance: string,
    version: number,
    status: string,
    reason: string,
    user: string,
  ) {
    return type === 'contract_amendment'
      ? this.amendments.applyApproval(m, id, instance, version, status, reason, user)
      : this.finance.applyApproval(m, type, id, instance, version, status, reason, user);
  }
  async submit(user: string, dto: SubmitApprovalDto) {
    const actor = await this.permission(user, 'submit');
    requireSupportedBusiness(dto.businessType);
    return this.db.transaction('READ COMMITTED', async (m) => {
      const business = await this.beginApproval(
        m,
        dto.businessType,
        dto.businessId,
        user,
        dto.expectedVersion,
      );
      const initial = await this.template(m, dto.templateId);
      await m.getRepository(Template).findOneOrFail({
        where: { familyId: initial.familyId, version: 1 },
        lock: { mode: 'pessimistic_write' },
      });
      const t = await this.template(m, dto.templateId);
      if (t.status !== 'PUBLISHED' || t.businessType !== dto.businessType)
        throw new BadRequestException('请选择该业务已发布的审批模板');
      const workflow = await this.resolved(t.nodes, m);
      for (const n of workflow)
        for (const u of n.users)
          await (dto.businessType === 'contract_amendment'
            ? this.amendments.get(dto.businessId, u.id, m)
            : this.finance.get(dto.businessType, dto.businessId, u.id));
      const previous = await m.getRepository(Instance).findOne({
        where: { businessType: dto.businessType, businessId: dto.businessId },
        order: { createdAt: 'DESC', id: 'DESC' },
      });
      if (
        previous &&
        (!dto.previousInstanceId ||
          dto.previousInstanceId !== previous.id ||
          previous.applicantId !== user ||
          !(
            ['REJECTED', 'WITHDRAWN', 'CANCELLED'].includes(previous.status) ||
            (previous.status === 'APPROVED' && Number(business.version) > previous.businessVersion)
          ))
      )
        throw new ConflictException('重新提交需由原申请人关联最近一条已驳回或撤回的审批');
      if (!previous && dto.previousInstanceId) throw new BadRequestException('原审批记录不匹配');
      const department = actor.primaryDepartmentId
        ? await m.getRepository(DepartmentEntity).findOneBy({ id: actor.primaryDepartmentId })
        : null;
      const i = m.getRepository(Instance).create({
        id: randomUUID(),
        templateId: t.id,
        templateVersion: t.version,
        title: String(business.name),
        businessType: dto.businessType,
        businessId: dto.businessId,
        businessVersion: Number(business.version),
        applicantId: user,
        applicantName: actor.displayName,
        applicantDepartment: department?.name ?? '未设置部门',
        ownerId: business.ownerId,
        departmentId: business.departmentId,
        teamId: business.teamId,
        customerId: String(business.customerId),
        previousInstanceId: previous?.id ?? null,
        status: 'PENDING',
        currentNode: 0,
        snapshot: JSON.parse(JSON.stringify(business)),
        workflow,
      });
      await m.getRepository(Instance).save(i);
      await this.applyApproval(
        m,
        i.businessType,
        i.businessId,
        i.id,
        i.businessVersion,
        'PENDING',
        '',
        user,
      );
      await this.enter(m, i);
      await this.action(m, i, user, 'SUBMIT', 'DRAFT', '提交审批');
      return i;
    });
  }
  async decide(id: string, user: string, dto: ApprovalDecisionDto, approve: boolean) {
    await this.permission(user, approve ? 'approve' : 'reject');
    if (!approve && !dto.opinion.trim()) throw new BadRequestException('请填写驳回原因');
    await this.canRead(id, user);
    return this.db.transaction('READ COMMITTED', async (m) => {
      const i = await m
        .getRepository(Instance)
        .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!i) throw new NotFoundException('审批不存在');
      assertPending(i.status);
      await this.canRead(id, user, m);
      const task = await m
        .getRepository(Task)
        .findOneBy({ id: dto.taskId, instanceId: id, approverId: user });
      if (!task) throw new ForbiddenException('此审批任务未分配给您');
      if (task.status !== 'PENDING' || task.nodePosition !== i.currentNode)
        throw new ConflictException('任务已失效或尚未进入该审批节点');
      await this.validateApproval(m, i.businessType, i.businessId, i.id, i.businessVersion);
      task.status = approve ? 'APPROVED' : 'REJECTED';
      task.opinion = dto.opinion.trim();
      task.processedAt = new Date();
      await m.getRepository(Task).save(task);
      if (!approve) i.status = 'REJECTED';
      else {
        const tasks = await m
          .getRepository(Task)
          .findBy({ instanceId: id, nodePosition: i.currentNode });
        if (
          nodeCompleted(
            i.workflow[i.currentNode].rule,
            tasks.map((t) => t.status),
          )
        ) {
          await m
            .getRepository(Task)
            .update(
              { instanceId: id, nodePosition: i.currentNode, status: 'PENDING' },
              { status: 'SKIPPED', processedAt: new Date() },
            );
          if (i.currentNode + 1 === i.workflow.length) i.status = 'APPROVED';
          else {
            i.currentNode++;
            await this.enter(m, i);
          }
        }
      }
      if (i.status !== 'PENDING') {
        await m
          .getRepository(Task)
          .update(
            { instanceId: id, status: 'PENDING' },
            { status: 'CANCELLED', processedAt: new Date() },
          );
        await this.applyApproval(
          m,
          i.businessType,
          i.businessId,
          i.id,
          i.businessVersion,
          i.status,
          dto.opinion,
          user,
        );
        await notify(m, {
          recipientId: i.applicantId,
          eventKey: 'approval:result:' + id,
          kind: 'APPROVAL_' + i.status,
          title: notificationTitle((approve ? '审批全部通过：' : '审批被驳回：') + i.title),
          resourceCode: 'approval',
          resourceId: id,
        });
      }
      await m.getRepository(Instance).save(i);
      await this.action(
        m,
        i,
        user,
        approve ? 'APPROVE' : 'REJECT',
        'PENDING',
        dto.opinion.trim(),
        task.nodePosition,
      );
      return i;
    });
  }
  async withdraw(id: string, user: string, opinion: string) {
    await this.permission(user, 'withdraw');
    await this.canRead(id, user);
    if (!opinion.trim()) throw new BadRequestException('请填写撤回原因');
    return this.db.transaction('READ COMMITTED', async (m) => {
      const i = await m
        .getRepository(Instance)
        .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!i) throw new NotFoundException('审批不存在');
      if (i.applicantId !== user) throw new ForbiddenException('只有申请人可以撤回审批');
      assertPending(i.status);
      const tasks = await m.getRepository(Task).findBy({ instanceId: id, status: 'PENDING' });
      await m
        .getRepository(Task)
        .update(
          { instanceId: id, status: 'PENDING' },
          { status: 'CANCELLED', processedAt: new Date() },
        );
      i.status = 'WITHDRAWN';
      await this.applyApproval(
        m,
        i.businessType,
        i.businessId,
        i.id,
        i.businessVersion,
        'WITHDRAWN',
        opinion,
        user,
      );
      await m.getRepository(Instance).save(i);
      await this.action(m, i, user, 'WITHDRAW', 'PENDING', opinion.trim());
      for (const t of tasks)
        await notify(m, {
          recipientId: t.approverId,
          eventKey: 'approval:withdraw:' + id,
          kind: 'APPROVAL_WITHDRAWN',
          title: notificationTitle('审批已撤回：' + i.title),
          resourceCode: 'approval',
          resourceId: id,
        });
      return i;
    });
  }
  /** Invoked by the existing notifications Bull job; deterministic task keys repair delivery without duplicates. */
  async reconcileNotifications() {
    const tasks = await this.db
      .getRepository(Task)
      .createQueryBuilder('t')
      .innerJoin(
        Instance,
        'i',
        "i.id=t.instanceId AND i.status='PENDING' AND i.currentNode=t.nodePosition",
      )
      .where("t.status='PENDING'")
      .andWhere(
        "NOT EXISTS(SELECT 1 FROM sys_notification n WHERE n.event_key=CONCAT('approval:task:',t.id) AND n.recipient_id=t.approverId)",
      )
      .take(100)
      .getMany();
    for (const t of tasks) {
      const i = await this.db.getRepository(Instance).findOneByOrFail({ id: t.instanceId });
      await this.taskNotice(this.db.manager, i, t);
    }
    return tasks.length;
  }
}
