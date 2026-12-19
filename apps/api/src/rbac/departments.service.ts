import { RegistrationInvitationEntity } from '../database/entities/registration-invitation.entity';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type {
  DepartmentDetail,
  DepartmentNode,
  DepartmentSummary,
  UserSummary,
} from '@doccrm/shared';
import { In, IsNull, MoreThan, Repository } from 'typeorm';
import { AuditService } from '../logging/audit.service';
import { DepartmentMemberEntity } from '../database/entities/department-member.entity';
import { DepartmentEntity } from '../database/entities/department.entity';
import { UserEntity } from '../database/entities/user.entity';
import { AdminUsersService } from './admin-users.service';
import { type ActorContext } from './actor-context';
import {
  type AddDepartmentMembersDto,
  type CreateDepartmentDto,
  type UpdateDepartmentDto,
} from './dto/departments.dto';
import { DepartmentHierarchyService } from './department-hierarchy.service';
import { PermissionService } from './permission.service';
import { JitwordSessionService } from '../jitword/jitword-session.service';

interface MemberCounts {
  users: Map<string, Set<string>>;
}

@Injectable()
export class DepartmentsService {
  constructor(
    @InjectRepository(DepartmentEntity)
    private readonly departmentRepository: Repository<DepartmentEntity>,
    @InjectRepository(DepartmentMemberEntity)
    private readonly memberRepository: Repository<DepartmentMemberEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    private readonly hierarchy: DepartmentHierarchyService,
    private readonly permissionService: PermissionService,
    private readonly adminUsersService: AdminUsersService,
    private readonly auditService: AuditService,
    private readonly jitwordSessions: JitwordSessionService,
  ) {}

  async list(options: {
    format?: 'tree' | 'flat';
    q?: string;
    status?: string;
  }, allowedDepartmentIds: string[] | null = null): Promise<DepartmentNode[] | DepartmentSummary[]> {
    const queryBuilder = this.departmentRepository
      .createQueryBuilder('department')
      .where('department.deletedAt IS NULL');

    if (allowedDepartmentIds !== null) {
      if (!allowedDepartmentIds.length) return [];
      queryBuilder.andWhere('department.id IN (:...allowedDepartmentIds)', { allowedDepartmentIds });
    }
    if (options.status) {
      queryBuilder.andWhere('department.status = :status', { status: options.status });
    }

    if (options.q) {
      queryBuilder.andWhere('(department.name LIKE :keyword OR department.code LIKE :keyword)', {
        keyword: `%${options.q.trim()}%`,
      });
    }

    const departments = await queryBuilder
      .orderBy('department.sortOrder', 'ASC')
      .addOrderBy('department.name', 'ASC')
      .getMany();

    if (options.format === 'flat') {
      return departments.map((department) =>
        this.permissionService.toDepartmentSummary(department),
      );
    }

    const [memberCounts, leaderNames] = await Promise.all([
      this.getMemberCounts(),
      this.getLeaderNames(departments),
    ]);

    return this.buildTree(departments, memberCounts, leaderNames);
  }

  async getById(id: string): Promise<DepartmentDetail> {
    const department = await this.getEntity(id);
    const [all, memberCounts, leaderNames] = await Promise.all([
      this.departmentRepository.find({
        where: { deletedAt: IsNull() },
        order: { sortOrder: 'ASC', name: 'ASC' },
      }),
      this.getMemberCounts(),
      this.getLeaderNames([department]),
    ]);
    const tree = this.buildTree(all, memberCounts, leaderNames);
    const children = this.findNode(tree, department.id)?.children ?? [];
    const members = await this.getMembers(id);

    return {
      ...this.toNode(department, memberCounts, leaderNames),
      children,
      members,
    };
  }

  async create(dto: CreateDepartmentDto, actor: ActorContext): Promise<DepartmentDetail> {
    const parent = await this.validateParent(dto.type, dto.parentId ?? null);
    await this.assertCodeAvailable(dto.code);
    await this.validateLeader(dto.leaderId ?? null);

    const department = this.departmentRepository.create({
      parentId: parent?.id ?? null,
      name: dto.name.trim(),
      code: dto.code.trim().toUpperCase(),
      type: dto.type,
      description: dto.description?.trim() || null,
      sortOrder: dto.sortOrder ?? 0,
      status: 'ACTIVE',
      leaderId: dto.leaderId ?? null,
    });
    const saved = await this.departmentRepository.save(department);

    await this.auditService.record({
      action: 'system.department.created',
      userId: actor.actorId,
      resourceType: 'department',
      resourceId: saved.id,
      ip: actor.ip,
      userAgent: actor.userAgent,
      summary: `创建${this.typeLabel(saved.type)} ${saved.name}`,
      metadata: {
        code: saved.code,
        type: saved.type,
        parentId: saved.parentId,
      },
    });

    return this.getById(saved.id);
  }

  async update(
    id: string,
    dto: UpdateDepartmentDto,
    actor: ActorContext,
  ): Promise<DepartmentDetail> {
    const department = await this.getEntity(id);
    const changes: Record<string, unknown> = {};

    if (dto.parentId !== undefined && dto.parentId !== department.parentId) {
      await this.validateParent(department.type, dto.parentId ?? null, id);
      changes.parentId = dto.parentId ?? null;
      department.parentId = dto.parentId ?? null;
    }

    if (dto.name !== undefined && dto.name !== department.name) {
      changes.name = dto.name;
      department.name = dto.name.trim();
    }

    if (dto.code !== undefined && dto.code !== department.code) {
      await this.assertCodeAvailable(dto.code, id);
      changes.code = dto.code;
      department.code = dto.code.trim().toUpperCase();
    }

    if (dto.description !== undefined) {
      const description = dto.description?.trim() || null;

      if (description !== department.description) {
        changes.description = description;
        department.description = description;
      }
    }

    if (dto.sortOrder !== undefined && dto.sortOrder !== department.sortOrder) {
      changes.sortOrder = dto.sortOrder;
      department.sortOrder = dto.sortOrder;
    }

    if (dto.leaderId !== undefined) {
      await this.validateLeader(dto.leaderId ?? null);

      if ((dto.leaderId ?? null) !== department.leaderId) {
        changes.leaderId = dto.leaderId ?? null;
        department.leaderId = dto.leaderId ?? null;
      }
    }

    if (Object.keys(changes).length === 0) {
      return this.getById(id);
    }

    await this.departmentRepository.save(department);
    if (changes.parentId !== undefined || changes.leaderId !== undefined)
      await this.revokeDepartmentMembers(id, 'DEPARTMENT_SCOPE_CHANGED');

    await this.auditService.record({
      action: 'system.department.updated',
      userId: actor.actorId,
      resourceType: 'department',
      resourceId: department.id,
      ip: actor.ip,
      userAgent: actor.userAgent,
      summary: `修改${this.typeLabel(department.type)} ${department.name}`,
      metadata: { changes },
    });

    return this.getById(id);
  }

  async disable(id: string, actor: ActorContext): Promise<DepartmentDetail> {
    const department = await this.getEntity(id);

    if (department.status === 'DISABLED') {
      throw new ConflictException('组织已处于停用状态');
    }

    department.status = 'DISABLED';
    await this.departmentRepository.save(department);
    await this.revokeDepartmentMembers(id, 'DEPARTMENT_DISABLED');

    await this.auditService.record({
      action: 'system.department.disabled',
      userId: actor.actorId,
      resourceType: 'department',
      resourceId: department.id,
      ip: actor.ip,
      userAgent: actor.userAgent,
      summary: `停用${this.typeLabel(department.type)} ${department.name}`,
      metadata: { code: department.code },
    });

    return this.getById(id);
  }

  async enable(id: string, actor: ActorContext): Promise<DepartmentDetail> {
    const department = await this.getEntity(id);
    const ancestors = await this.hierarchy.getAncestorIds(id);

    if (ancestors.length > 0) {
      const disabledAncestors = await this.departmentRepository.find({
        where: { id: In(ancestors), status: 'DISABLED', deletedAt: IsNull() },
      });

      if (disabledAncestors.length > 0) {
        throw new BadRequestException('请先启用上级组织');
      }
    }

    department.status = 'ACTIVE';
    await this.departmentRepository.save(department);

    await this.auditService.record({
      action: 'system.department.enabled',
      userId: actor.actorId,
      resourceType: 'department',
      resourceId: department.id,
      ip: actor.ip,
      userAgent: actor.userAgent,
      summary: `启用${this.typeLabel(department.type)} ${department.name}`,
      metadata: { code: department.code },
    });

    return this.getById(id);
  }

  async remove(id: string, actor: ActorContext): Promise<void> {
    const department = await this.getEntity(id);
    const childCount = await this.departmentRepository.count({
      where: { parentId: department.id, deletedAt: IsNull() },
    });

    if (childCount > 0) {
      throw new ConflictException('存在下级组织，不能删除');
    }

    const [memberCount, primaryUserCount] = await Promise.all([
      this.memberRepository.count({ where: { departmentId: department.id } }),
      this.userRepository.count({
        where: { primaryDepartmentId: department.id, deletedAt: IsNull() },
      }),
    ]);

    if (memberCount > 0 || primaryUserCount > 0) {
      throw new ConflictException('组织仍有成员，不能删除');
    }

    const invitations = await this.departmentRepository.manager.getRepository(RegistrationInvitationEntity).countBy({ departmentId: id, usedAt: IsNull(), revokedAt: IsNull(), expiresAt: MoreThan(new Date()) });
    if (invitations) throw new ConflictException('组织仍有有效邀请，请先撤销邀请再删除组织');
    department.leaderId = null;
    await this.departmentRepository.save(department);
    await this.departmentRepository.update(department.id, {
      deletedAt: new Date(),
      updatedAt: new Date(),
    });

    await this.auditService.record({
      action: 'system.department.deleted',
      userId: actor.actorId,
      resourceType: 'department',
      resourceId: department.id,
      ip: actor.ip,
      userAgent: actor.userAgent,
      summary: `删除${this.typeLabel(department.type)} ${department.name}`,
      metadata: { code: department.code, type: department.type, parentId: department.parentId },
    });
  }

  async getMembers(id: string): Promise<UserSummary[]> {
    await this.getEntity(id);
    const ids = [...await this.hierarchy.getDescendantIds([id])];
    const [primaryUsers, memberships] = await Promise.all([
      this.userRepository.find({ where: { primaryDepartmentId: In(ids), deletedAt: IsNull() }, select: { id: true } }),
      this.memberRepository.find({ where: { departmentId: In(ids) } }),
    ]);
    const userIds = new Set([...primaryUsers.map(u => u.id), ...memberships.map(m => m.userId)]);

    if (userIds.size === 0) {
      return [];
    }

    const users = await this.userRepository.find({
      where: { id: In([...userIds]), deletedAt: IsNull() },
      relations: { primaryDepartment: true },
      order: { displayName: 'ASC' },
    });

    return this.adminUsersService.toSummaries(users);
  }

  async addMembers(
    id: string,
    dto: AddDepartmentMembersDto,
    actor: ActorContext,
  ): Promise<UserSummary[]> {
    const department = await this.getEntity(id);

    if (department.type !== 'TEAM') {
      throw new BadRequestException('只有团队支持直接维护成员');
    }

    if (dto.userIds.length > 0) {
      const users = await this.userRepository.find({
        where: { id: In(dto.userIds), deletedAt: IsNull() },
      });

      if (users.length !== dto.userIds.length) {
        throw new BadRequestException('包含不存在的用户');
      }

      const activeUsers = users.filter((user) => user.status === 'ACTIVE');

      if (activeUsers.length !== users.length) {
        throw new BadRequestException('不能将停用用户加入团队');
      }

      const existing = await this.memberRepository.find({
        where: { departmentId: department.id, userId: In(dto.userIds) },
      });
      const existingIds = new Set(existing.map((member) => member.userId));
      const newUserIds = dto.userIds.filter((userId) => !existingIds.has(userId));

      if (newUserIds.length > 0) {
        await this.memberRepository.insert(
          newUserIds.map((userId) => ({
            departmentId: department.id,
            userId,
          })),
        );
        for (const userId of newUserIds)
          await this.jitwordSessions.revokeForUser(userId, 'DEPARTMENT_MEMBERSHIP_CHANGED');
      }

      await this.auditService.record({
        action: 'system.department.members.added',
        userId: actor.actorId,
        resourceType: 'department',
        resourceId: department.id,
        ip: actor.ip,
        userAgent: actor.userAgent,
        summary: `向团队 ${department.name} 添加成员`,
        metadata: { userIds: newUserIds },
      });
    }

    return this.getMembers(id);
  }

  async removeMember(id: string, userId: string, actor: ActorContext): Promise<UserSummary[]> {
    const department = await this.getEntity(id);

    if (department.type !== 'TEAM') {
      throw new BadRequestException('只有团队支持直接维护成员');
    }

    const result = await this.memberRepository.delete({
      departmentId: department.id,
      userId,
    });

    if (!result.affected) {
      const primaryMember = await this.userRepository.findOne({
        where: { id: userId, primaryDepartmentId: department.id, deletedAt: IsNull() },
        select: { id: true },
      });

      if (primaryMember) {
        throw new BadRequestException(
          '该成员的组织归属即为当前团队，请在用户管理中调整其组织归属',
        );
      }

      throw new NotFoundException('该用户不是团队成员');
    }
    await this.jitwordSessions.revokeForUser(userId, 'DEPARTMENT_MEMBERSHIP_CHANGED');

    await this.auditService.record({
      action: 'system.department.members.removed',
      userId: actor.actorId,
      resourceType: 'department',
      resourceId: department.id,
      ip: actor.ip,
      userAgent: actor.userAgent,
      summary: `从团队 ${department.name} 移除成员`,
      metadata: { removedUserId: userId },
    });

    return this.getMembers(id);
  }

  private async revokeDepartmentMembers(id: string, reason: string): Promise<void> {
    const descendants = await this.hierarchy.getDescendantIds([id]);
    const departmentIds = [...new Set([id, ...descendants])];
    const [primaryUsers, memberships] = await Promise.all([
      this.userRepository.find({
        where: { primaryDepartmentId: In(departmentIds), deletedAt: IsNull() },
        select: { id: true },
      }),
      this.memberRepository.find({
        where: { departmentId: In(departmentIds) },
        select: { userId: true },
      }),
    ]);
    const userIds = new Set([
      ...primaryUsers.map((user) => user.id),
      ...memberships.map((member) => member.userId),
    ]);
    for (const userId of userIds) await this.jitwordSessions.revokeForUser(userId, reason);
  }

  private async getEntity(id: string): Promise<DepartmentEntity> {
    const department = await this.departmentRepository.findOne({
      where: { id, deletedAt: IsNull() },
    });

    if (!department) {
      throw new NotFoundException('组织不存在');
    }

    return department;
  }

  private async validateParent(
    type: DepartmentEntity['type'],
    parentId: string | null,
    currentId?: string,
  ): Promise<DepartmentEntity | null> {
    if (type === 'COMPANY') {
      if (parentId) {
        throw new BadRequestException('公司必须为根节点');
      }

      return null;
    }

    if (!parentId) {
      throw new BadRequestException(
        type === 'TEAM' ? '团队必须归属到部门' : '部门必须归属到上级组织',
      );
    }

    if (parentId === currentId) {
      throw new BadRequestException('不能将组织设置为自己的上级');
    }

    const parent = await this.getEntity(parentId);

    if (type === 'TEAM' && parent.type !== 'DEPARTMENT') {
      throw new BadRequestException('团队只能归属到部门');
    }

    if (type === 'DEPARTMENT' && parent.type !== 'COMPANY' && parent.type !== 'DEPARTMENT') {
      throw new BadRequestException('部门只能归属到公司或上级部门');
    }

    if (currentId) {
      const descendants = await this.hierarchy.getDescendantIds([currentId]);

      if (descendants.has(parentId)) {
        throw new BadRequestException('调整上级组织会形成循环结构');
      }
    }

    return parent;
  }

  private async assertCodeAvailable(code: string, excludeId?: string): Promise<void> {
    const normalized = code.trim().toUpperCase();
    const existing = await this.departmentRepository.findOne({
      where: { code: normalized },
      withDeleted: true,
    });

    if (existing && existing.id !== excludeId) {
      throw new ConflictException('组织编码已被使用');
    }
  }

  private async validateLeader(leaderId: string | null): Promise<void> {
    if (!leaderId) {
      return;
    }

    const leader = await this.userRepository.findOne({
      where: { id: leaderId, deletedAt: IsNull() },
    });

    if (!leader) {
      throw new BadRequestException('负责人不存在');
    }

    if (leader.status !== 'ACTIVE') {
      throw new BadRequestException('负责人必须是启用状态的用户');
    }
  }

  private async getMemberCounts(): Promise<MemberCounts> {
    const [departments, users, memberships] = await Promise.all([
      this.departmentRepository.find({ where: { deletedAt: IsNull() }, select: { id: true, parentId: true } }),
      this.userRepository.find({ where: { deletedAt: IsNull() }, select: { id: true, primaryDepartmentId: true } }),
      this.memberRepository.find(),
    ]);
    const activeUsers = new Set(users.map(u => u.id));
    const parents = new Map(departments.map(d => [d.id, d.parentId]));
    const result = new Map<string, Set<string>>();
    const add = (departmentId: string | null, userId: string) => {
      const seen = new Set<string>();
      let id = departmentId;
      while (id && parents.has(id) && !seen.has(id)) {
        seen.add(id);
        const members = result.get(id) ?? new Set<string>();
        members.add(userId); result.set(id, members);
        id = parents.get(id) ?? null;
      }
    };
    for (const user of users) add(user.primaryDepartmentId, user.id);
    for (const member of memberships) if (activeUsers.has(member.userId)) add(member.departmentId, member.userId);
    return { users: result };
  }

  private async getLeaderNames(departments: DepartmentEntity[]): Promise<Map<string, string>> {
    const leaderIds = [
      ...new Set(departments.map((department) => department.leaderId).filter(Boolean)),
    ];

    if (leaderIds.length === 0) {
      return new Map();
    }

    const leaders = await this.userRepository.find({
      where: { id: In(leaderIds as string[]) },
      select: { id: true, displayName: true },
    });

    return new Map(leaders.map((leader) => [leader.id, leader.displayName]));
  }

  private buildTree(
    departments: DepartmentEntity[],
    memberCounts: MemberCounts,
    leaderNames: Map<string, string>,
  ): DepartmentNode[] {
    const nodeById = new Map(
      departments.map((department) => [
        department.id,
        { ...this.toNode(department, memberCounts, leaderNames), children: [] as DepartmentNode[] },
      ]),
    );
    const roots: DepartmentNode[] = [];

    for (const node of nodeById.values()) {
      if (node.parentId && nodeById.has(node.parentId)) {
        nodeById.get(node.parentId)?.children.push(node);
      } else {
        roots.push(node);
      }
    }

    const sortNodes = (nodes: DepartmentNode[]): void => {
      nodes.sort(
        (left, right) =>
          left.sortOrder - right.sortOrder || left.name.localeCompare(right.name, 'zh-CN'),
      );

      for (const node of nodes) {
        sortNodes(node.children);
      }
    };

    sortNodes(roots);

    return roots;
  }

  private findNode(nodes: DepartmentNode[], id: string): DepartmentNode | null {
    for (const node of nodes) {
      if (node.id === id) {
        return node;
      }

      const found = this.findNode(node.children, id);

      if (found) {
        return found;
      }
    }

    return null;
  }

  private toNode(
    department: DepartmentEntity,
    memberCounts: MemberCounts,
    leaderNames: Map<string, string>,
  ): DepartmentNode {
    return {
      id: department.id,
      parentId: department.parentId,
      name: department.name,
      code: department.code,
      type: department.type,
      description: department.description,
      sortOrder: department.sortOrder,
      status: department.status,
      leaderId: department.leaderId,
      leaderName: department.leaderId ? (leaderNames.get(department.leaderId) ?? null) : null,
      memberCount: memberCounts.users.get(department.id)?.size ?? 0,
      children: [],
    };
  }

  private typeLabel(type: DepartmentEntity['type']): string {
    switch (type) {
      case 'COMPANY':
        return '公司';
      case 'DEPARTMENT':
        return '部门';
      case 'TEAM':
        return '团队';
      default:
        return '组织';
    }
  }
}
