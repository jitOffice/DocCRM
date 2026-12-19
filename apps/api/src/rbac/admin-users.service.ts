import { assertResetPassword } from '../users/password-rules';
import { PasswordResetCredentialsService } from './password-reset-credentials.service';
import { RegistrationInvitationEntity } from '../database/entities/registration-invitation.entity';
import { notify } from '../notifications/writer';
import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type {
  PaginatedData,
  RegistrationHistoryItem,
  RegistrationHistoryReviewer,
  RoleSummary,
  UserDetail,
  UserSummary,
} from '@doccrm/shared';
import { In, IsNull, Repository } from 'typeorm';
import { DataSource } from 'typeorm';
import { AuditService } from '../logging/audit.service';
import { DepartmentMemberEntity } from '../database/entities/department-member.entity';
import { DepartmentEntity } from '../database/entities/department.entity';
import { OperationLogEntity } from '../database/entities/operation-log.entity';
import { RefreshTokenEntity } from '../database/entities/refresh-token.entity';
import { RoleEntity } from '../database/entities/role.entity';
import { UserRoleEntity } from '../database/entities/user-role.entity';
import { UserEntity } from '../database/entities/user.entity';
import { PasswordService } from '../users/password.service';
import { type ActorContext } from './actor-context';
import {
  type AssignUserRolesDto,
  type ApproveRegistrationDto,
  type CreateUserDto,
  type UpdateUserDto,
  type RejectRegistrationDto,
  type ResetUserPasswordDto,
  type UserListQueryDto,
} from './dto/admin-users.dto';
import { PermissionService } from './permission.service';
import { OrganizationResolverService } from './organization-resolver.service';
import { JitwordSessionService } from '../jitword/jitword-session.service';
import { SYSTEM_ADMIN_ROLE } from './rbac.constants';

@Injectable()
export class AdminUsersService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(UserRoleEntity)
    private readonly userRoleRepository: Repository<UserRoleEntity>,
    @InjectRepository(RoleEntity)
    private readonly roleRepository: Repository<RoleEntity>,
    @InjectRepository(DepartmentEntity)
    private readonly departmentRepository: Repository<DepartmentEntity>,
    @InjectRepository(DepartmentMemberEntity)
    private readonly memberRepository: Repository<DepartmentMemberEntity>,
    @InjectRepository(RefreshTokenEntity)
    private readonly refreshTokenRepository: Repository<RefreshTokenEntity>,
    @InjectRepository(OperationLogEntity)
    private readonly operationLogRepository: Repository<OperationLogEntity>,
    private readonly dataSource: DataSource,
    private readonly passwordService: PasswordService,
    private readonly permissionService: PermissionService,
    private readonly auditService: AuditService,
    private readonly jitwordSessions: JitwordSessionService,
    private readonly resetCredentials: PasswordResetCredentialsService,
    private readonly organizationResolver: OrganizationResolverService,
  ) {}

  async list(query: UserListQueryDto, allowedDepartmentIds: string[] | null = null): Promise<PaginatedData<UserSummary>> {
    const queryBuilder = this.userRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.primaryDepartment', 'primaryDepartment')
      .where('user.deletedAt IS NULL');

    if (query.q) {
      const keyword = `%${query.q.trim()}%`;
      queryBuilder.andWhere(
        '(user.username LIKE :keyword OR user.email LIKE :keyword OR user.displayName LIKE :keyword OR user.phone LIKE :keyword)',
        { keyword },
      );
    }

    if (query.status) {
      queryBuilder.andWhere('user.status = :status', { status: query.status });
    }

    if (allowedDepartmentIds !== null) {
      if (!allowedDepartmentIds.length) queryBuilder.andWhere('1 = 0');
      else queryBuilder.andWhere('(user.primaryDepartmentId IN (:...allowedDepartmentIds) OR EXISTS (SELECT 1 FROM sys_department_member scoped_member WHERE scoped_member.user_id = user.id AND scoped_member.department_id IN (:...allowedDepartmentIds)))', { allowedDepartmentIds });
    }
    if (query.departmentId && query.includeDescendants) {
      const rows = await this.departmentRepository.find({ where: { deletedAt: IsNull() }, select: { id: true, parentId: true } });
      const departmentIds = new Set([query.departmentId]);
      let size = 0;
      while (size !== departmentIds.size) {
        size = departmentIds.size;
        for (const row of rows) if (row.parentId && departmentIds.has(row.parentId)) departmentIds.add(row.id);
      }
      const scopedIds = [...departmentIds].filter(id => allowedDepartmentIds === null || allowedDepartmentIds.includes(id));
      if (!scopedIds.length) queryBuilder.andWhere('1 = 0');
      else queryBuilder.andWhere('(user.primaryDepartmentId IN (:...scopedIds) OR EXISTS (SELECT 1 FROM sys_department_member member WHERE member.user_id = user.id AND member.department_id IN (:...scopedIds)))', { scopedIds });
    } else if (query.departmentId) {
      queryBuilder.andWhere(
        '(user.primaryDepartmentId = :departmentId OR EXISTS (SELECT 1 FROM sys_department_member member WHERE member.user_id = user.id AND member.department_id = :departmentId))',
        { departmentId: query.departmentId },
      );
    }

    if (query.roleId) {
      queryBuilder.andWhere(
        'EXISTS (SELECT 1 FROM sys_user_role userRole WHERE userRole.user_id = user.id AND userRole.role_id = :roleId)',
        { roleId: query.roleId },
      );
    }

    const [users, total] = await queryBuilder
      .addSelect('COALESCE(user.registrationSubmittedAt, user.createdAt)', 'registrationSortAt')
      .orderBy('registrationSortAt', 'DESC')
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize)
      .getManyAndCount();

    return {
      items: await this.toUserSummaries(users),
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.ceil(total / query.pageSize),
    };
  }

  async toSummaries(users: UserEntity[]): Promise<UserSummary[]> {
    return this.toUserSummaries(users);
  }

  async getById(id: string): Promise<UserDetail> {
    const user = await this.getEntity(id);
    const summaries = await this.toUserSummaries([user]);

    return {
      ...summaries[0],
      updatedAt: user.updatedAt.toISOString(),
    };
  }

  async create(dto: CreateUserDto, actor: ActorContext): Promise<UserDetail> {
    const username = dto.username.trim();
    const email = dto.email.trim().toLowerCase();

    await this.assertUnique({ username, email });
    await this.validateDepartment(dto.primaryDepartmentId ?? null);
    const roles = await this.validateRoles(dto.roleIds ?? []);
    if (roles.length && !(await this.permissionService.hasPermission(actor.actorId, 'system:role:assign')))
      throw new ForbiddenException('没有分配角色的权限');
    if (roles.some(r => r.code === SYSTEM_ADMIN_ROLE)) await this.assertSystemAdministrator(actor.actorId);
    const passwordHash = await this.passwordService.hash(dto.password);

    const userId = await this.dataSource.transaction(async (manager) => {
      const user = manager.getRepository(UserEntity).create({
        username,
        email,
        passwordHash,
        displayName: dto.displayName.trim(),
        phone: dto.phone?.trim() || null,
        primaryDepartmentId: dto.primaryDepartmentId ?? null,
        status: dto.status ?? 'ACTIVE',
        authVersion: 0,
        lastLoginAt: null,
      });
      const saved = await manager.getRepository(UserEntity).save(user);
      if (roles.length) await manager.getRepository(UserRoleEntity).insert(roles.map(role => ({ userId: saved.id, roleId: role.id, assignedBy: actor.actorId })));
      await this.auditService.record({ action: 'system.user.created', userId: actor.actorId, resourceType: 'user', resourceId: saved.id,
        ip: actor.ip, userAgent: actor.userAgent, summary: '创建成员并分配角色', metadata: { roleIds: roles.map(r => r.id), departmentId: saved.primaryDepartmentId } }, manager);
      return saved.id;
    });

    await this.auditService.record({
      action: 'system.user.created',
      userId: actor.actorId,
      resourceType: 'user',
      resourceId: userId,
      ip: actor.ip,
      userAgent: actor.userAgent,
      summary: `创建用户 ${username}（${email}）`,
      metadata: {
        username,
        email,
        displayName: dto.displayName,
        primaryDepartmentId: dto.primaryDepartmentId ?? null,
      },
    });

    return this.getById(userId);
  }

  async update(id: string, dto: UpdateUserDto, actor: ActorContext): Promise<UserDetail> {
    const user = await this.getEntity(id);
    const changes: Record<string, unknown> = {};
    let previousPrimaryTeamId: string | null = null;

    if (dto.username !== undefined && dto.username !== user.username) {
      await this.assertUnique({ username: dto.username, excludeUserId: user.id });
      changes.username = dto.username;
      user.username = dto.username;
    }

    if (dto.email !== undefined && dto.email !== user.email) {
      await this.assertUnique({ email: dto.email, excludeUserId: user.id });
      changes.email = dto.email;
      user.email = dto.email;
    }

    if (dto.displayName !== undefined && dto.displayName !== user.displayName) {
      changes.displayName = dto.displayName;
      user.displayName = dto.displayName;
    }

    if (dto.phone !== undefined) {
      const phone = dto.phone?.trim() || null;

      if (phone !== user.phone) {
        changes.phone = phone;
        user.phone = phone;
      }
    }

    if (dto.primaryDepartmentId !== undefined) {
      const departmentId = dto.primaryDepartmentId ?? null;

      if (departmentId !== user.primaryDepartmentId) {
        await this.validateDepartment(departmentId);
        previousPrimaryTeamId = await this.resolvePreviousTeamId(user.primaryDepartmentId);
        changes.primaryDepartmentId = departmentId;
        user.primaryDepartmentId = departmentId;
      }
    }

    if (Object.keys(changes).length === 0) {
      return this.getById(id);
    }

    if (previousPrimaryTeamId) {
      const removedTeamId = previousPrimaryTeamId;
      await this.dataSource.transaction(async (manager) => {
        await manager.getRepository(UserEntity).save(user);
        await manager.getRepository(DepartmentMemberEntity).delete({
          departmentId: removedTeamId,
          userId: user.id,
        });
      });
    } else {
      await this.userRepository.save(user);
    }
    if (changes.primaryDepartmentId !== undefined)
      await this.jitwordSessions.revokeForUser(user.id, 'USER_PRIMARY_DEPARTMENT_CHANGED');

    await this.auditService.record({
      action: 'system.user.updated',
      userId: actor.actorId,
      resourceType: 'user',
      resourceId: user.id,
      ip: actor.ip,
      userAgent: actor.userAgent,
      summary: `修改用户 ${user.username}`,
      metadata: { changes },
    });

    return this.getById(id);
  }

  async setRoles(id: string, dto: AssignUserRolesDto, actor: ActorContext): Promise<UserDetail> {
    const user = await this.getEntity(id);
    const roles = await this.validateRoles(dto.roleIds);
    if (user.status === 'PENDING' && roles.some((role) => role.code === SYSTEM_ADMIN_ROLE)) {
      throw new BadRequestException('不能为待审核注册账号分配系统管理员角色');
    }
    const current = await this.userRoleRepository.find({ where: { userId: user.id } });
    const currentRoleIds = new Set(current.map((item) => item.roleId));
    const nextRoleIds = new Set(roles.map((role) => role.id));

    const adminRoleId = await this.getSystemAdminRoleId();

    if (adminRoleId && (currentRoleIds.has(adminRoleId) || nextRoleIds.has(adminRoleId))) {
      await this.assertSystemAdministrator(
        actor.actorId,
        '仅系统管理员可以分配或回收系统管理员角色',
      );
    }

    const currentRoles = current.length
      ? await this.roleRepository.find({ where: { id: In([...currentRoleIds]) } })
      : [];
    const added = roles.filter((role) => !currentRoleIds.has(role.id));
    const removed = currentRoles.filter((role) => !nextRoleIds.has(role.id));

    await this.dataSource.transaction(async (manager) => {
      // Share the same role-row lock with account deletion and disabling so concurrent
      // demotions cannot each observe another administrator and remove the final two.
      const lockedRole = await manager.getRepository(RoleEntity).findOne({ where: { code: SYSTEM_ADMIN_ROLE }, lock: { mode: 'pessimistic_write' } });
      if (lockedRole && !nextRoleIds.has(lockedRole.id)) {
        const assigned = await manager.getRepository(UserRoleEntity).findOneBy({ userId: id, roleId: lockedRole.id });
        if (assigned) {
          const count = await manager.getRepository(UserRoleEntity).createQueryBuilder('ur').innerJoin(UserEntity, 'u', 'u.id = ur.userId')
            .where('ur.roleId = :roleId AND u.status = :status AND u.deletedAt IS NULL', { roleId: lockedRole.id, status: 'ACTIVE' }).getCount();
          if (user.status === 'ACTIVE' && count <= 1) throw new ConflictException('必须保留至少一个启用状态的系统管理员');
        }
      }
      await manager.getRepository(UserRoleEntity).delete({ userId: user.id });

      if (roles.length > 0) {
        await manager.getRepository(UserRoleEntity).insert(
          roles.map((role) => ({
            userId: user.id,
            roleId: role.id,
            assignedBy: actor.actorId,
          })),
        );
      }
      if (added.length || removed.length)
        await notify(manager, {
          recipientId: user.id,
          eventKey: 'roles:' + randomUUID(),
          kind: 'PERMISSION_CHANGED',
          title: '账号角色已调整，请刷新页面确认可用功能',
        });
    });

    if (added.length || removed.length)
      await this.jitwordSessions.revokeForUser(user.id, 'USER_ROLES_CHANGED');

    await this.auditService.record({
      action: 'system.user.roles.assigned',
      userId: actor.actorId,
      resourceType: 'user',
      resourceId: user.id,
      ip: actor.ip,
      userAgent: actor.userAgent,
      summary: `调整用户 ${user.username} 的角色`,
      metadata: {
        added: added.map((role) => role.code),
        removed: removed.map((role) => role.code),
        roleCodes: roles.map((role) => role.code),
      },
    });

    return this.getById(id);
  }

  async resetPassword(
    id: string,
    dto: ResetUserPasswordDto,
    actor: ActorContext,
  ): Promise<{ success: true }> {
    await this.assertSystemAdministrator(actor.actorId, '仅系统管理员可以重置用户密码');
    await this.getEntity(id);
    // Also validate direct service calls; never trim or otherwise alter a password.
    assertResetPassword(dto.newPassword);

    try {
      const passwordHash = await this.passwordService.hash(dto.newPassword);
      await this.dataSource.transaction(async (manager) => {
        const users = manager.getRepository(UserEntity);
        const user = await users.findOne({
          where: { id, deletedAt: IsNull() },
          lock: { mode: 'pessimistic_write' },
        });
        if (!user) throw new NotFoundException('用户不存在');
        await this.resetCredentials.change(manager, user, passwordHash);
        await this.auditService.record(
          {
            action: 'system.user.password.reset',
            userId: actor.actorId,
            resourceType: 'user',
            resourceId: id,
            result: 'SUCCESS',
            ip: actor.ip,
            userAgent: actor.userAgent,
            summary: '管理员重置了用户密码。',
            metadata: {
              email: user.email,
              username: user.username,
              sessionRevocation: 'REQUESTED',
            },
          },
          manager,
        );
      });
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      // Driver errors can contain SQL parameters (including the hash). Never propagate them.
      throw new InternalServerErrorException('密码重置未完成，请稍后重试');
    }

    try {
      await this.resetCredentials.finish(id);
    } catch {
      await this.auditService.record({
        action: 'system.user.password.reset',
        userId: actor.actorId,
        resourceType: 'user',
        resourceId: id,
        result: 'FAILURE',
        ip: actor.ip,
        userAgent: actor.userAgent,
        summary: '密码已更新，文档会话撤销尚未完成。',
        metadata: { passwordChanged: true, sessionRevocation: 'PENDING' },
      });
      throw new ServiceUnavailableException('密码已更新，文档会话撤销正在处理中，请稍后重试');
    }
    return { success: true };
  }

  async remove(id: string, actor: ActorContext): Promise<{ id: string; deleted: true }> {
    if (id === actor.actorId) throw new BadRequestException('不能删除当前登录账号');
    await this.dataSource.transaction(async manager => {
      const role = await manager.getRepository(RoleEntity).findOne({ where: { code: SYSTEM_ADMIN_ROLE }, lock: { mode: 'pessimistic_write' } });
      const repository = manager.getRepository(UserEntity);
      const user = await repository.findOne({ where: { id, deletedAt: IsNull() }, lock: { mode: 'pessimistic_write' } });
      if (!user) throw new NotFoundException('用户不存在');
      if (role) {
        const assigned = await manager.getRepository(UserRoleEntity).findOneBy({ userId: id, roleId: role.id });
        if (assigned) {
          await this.assertSystemAdministrator(actor.actorId);
          const count = await manager.getRepository(UserRoleEntity).createQueryBuilder('ur').innerJoin(UserEntity, 'u', 'u.id = ur.userId')
            .where('ur.roleId = :roleId AND u.status = :status AND u.deletedAt IS NULL', { roleId: role.id, status: 'ACTIVE' }).getCount();
          if (user.status === 'ACTIVE' && count <= 1) throw new ConflictException('必须保留至少一个启用状态的系统管理员');
        }
      }
      const led = await manager.getRepository(DepartmentEntity).countBy({ leaderId: id, deletedAt: IsNull() });
      if (led) throw new ConflictException('请先移交该成员负责的组织，再删除成员');
      await repository.update(id, { status: 'DISABLED', primaryDepartmentId: null, authVersion: user.authVersion + 1, deletedAt: new Date() });
      await manager.getRepository(DepartmentMemberEntity).delete({ userId: id });
      await manager.getRepository(RefreshTokenEntity).update({ userId: id, revokedAt: IsNull() }, { revokedAt: new Date() });
      await this.jitwordSessions.markUserRevocation(manager, id, 'USER_DELETED');
      await this.auditService.record({ action: 'system.user.deleted', userId: actor.actorId, resourceType: 'user', resourceId: id,
        ip: actor.ip, userAgent: actor.userAgent, summary: '删除成员账号并保留历史业务关联', metadata: { softDeleted: true } }, manager);
    });
    await this.jitwordSessions.revokeForUser(id, 'USER_DELETED', true);
    return { id, deleted: true };
  }

  async disable(id: string, actor: ActorContext): Promise<UserDetail> {
    if (id === actor.actorId) throw new BadRequestException('不能停用当前登录账号');
    await this.dataSource.transaction(async manager => {
      const role = await manager.getRepository(RoleEntity).findOne({ where: { code: SYSTEM_ADMIN_ROLE }, lock: { mode: 'pessimistic_write' } });
      const repository = manager.getRepository(UserEntity);
      const user = await repository.findOne({ where: { id, deletedAt: IsNull() }, lock: { mode: 'pessimistic_write' } });
      if (!user) throw new NotFoundException('用户不存在');
      if (user.status === 'PENDING' || user.status === 'REJECTED') throw new ConflictException('注册申请必须通过注册审核处理，不能直接启停账号');
      if (user.status === 'DISABLED') throw new ConflictException('用户已处于停用状态');
      if (role && await manager.getRepository(UserRoleEntity).findOneBy({ userId: id, roleId: role.id })) {
        await this.assertSystemAdministrator(actor.actorId);
        const count = await manager.getRepository(UserRoleEntity).createQueryBuilder('ur').innerJoin(UserEntity, 'u', 'u.id = ur.userId')
          .where('ur.roleId = :roleId AND u.status = :status AND u.deletedAt IS NULL', { roleId: role.id, status: 'ACTIVE' }).getCount();
        if (count <= 1) throw new ConflictException('必须保留至少一个启用状态的系统管理员');
      }
      await repository.update(id, { status: 'DISABLED', authVersion: user.authVersion + 1 });
      await manager.getRepository(RefreshTokenEntity).update({ userId: id, revokedAt: IsNull() }, { revokedAt: new Date() });
      await this.jitwordSessions.markUserRevocation(manager, id, 'USER_DISABLED');
      await this.auditService.record({ action: 'system.user.disabled', userId: actor.actorId, resourceType: 'user', resourceId: id,
        ip: actor.ip, userAgent: actor.userAgent, summary: '停用用户 ' + user.username, metadata: { email: user.email } }, manager);
    });
    await this.jitwordSessions.revokeForUser(id, 'USER_DISABLED');
    return this.getById(id);
  }

  async enable(id: string, actor: ActorContext): Promise<UserDetail> {
    const user = await this.getEntity(id);

    if (user.status === 'PENDING' || user.status === 'REJECTED') {
      throw new ConflictException('注册申请必须通过注册审核处理，不能直接启停账号');
    }

    if (user.status === 'ACTIVE') {
      throw new ConflictException('用户已处于启用状态');
    }

    user.status = 'ACTIVE';
    user.authVersion += 1;
    await this.userRepository.save(user);

    await this.auditService.record({
      action: 'system.user.enabled',
      userId: actor.actorId,
      resourceType: 'user',
      resourceId: user.id,
      ip: actor.ip,
      userAgent: actor.userAgent,
      summary: `启用用户 ${user.username}`,
      metadata: { email: user.email },
    });

    return this.getById(id);
  }

  async approveRegistration(
    id: string,
    dto: ApproveRegistrationDto,
    actor: ActorContext,
  ): Promise<UserDetail> {
    await this.assertSystemAdministrator(actor.actorId);
    if (id === actor.actorId) throw new ForbiddenException('不能审核自己的注册申请');
    await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(UserEntity);
      const user = await repository.findOne({
        where: { id, deletedAt: IsNull() },
        lock: { mode: 'pessimistic_write' },
      });
      if (!user) throw new NotFoundException('用户不存在');
      if (user.status !== 'PENDING')
        throw new ConflictException('该注册申请已处理或不处于待审核状态');
      const applicationSubmittedAt = user.registrationSubmittedAt ?? user.createdAt;
      const invitation = await manager
        .getRepository(RegistrationInvitationEntity)
        .createQueryBuilder('invitation')
        .where('invitation.usedBy = :userId', { userId: id })
        .andWhere('invitation.usedAt >= :applicationSubmittedAt', { applicationSubmittedAt })
        .orderBy('invitation.usedAt', 'DESC')
        .getOne();
      if (invitation && (invitation.departmentId !== dto.primaryDepartmentId || dto.roleIds.some(roleId => !invitation.roleIds.includes(roleId))))
        throw new ForbiddenException('审核部门和角色必须在原邀请的授权范围内');
      if (!dto.primaryDepartmentId) throw new BadRequestException('请选择有效的主部门');
      const department = await manager.getRepository(DepartmentEntity).findOne({
        where: { id: dto.primaryDepartmentId, deletedAt: IsNull() },
        lock: { mode: 'pessimistic_read' },
      });
      if (!department || department.status !== 'ACTIVE')
        throw new BadRequestException('主部门不存在或已停用，请重新选择');
      if (!dto.roleIds?.length) throw new BadRequestException('请至少选择一个启用角色');
      const roles = await manager.getRepository(RoleEntity).find({
        where: { id: In(dto.roleIds) },
        lock: { mode: 'pessimistic_read' },
      });
      if (roles.length !== dto.roleIds.length || roles.some((role) => role.status !== 'ACTIVE')) {
        throw new BadRequestException('所选角色不存在、重复或已停用，请重新选择');
      }
      if (roles.some((role) => role.code === SYSTEM_ADMIN_ROLE))
        throw new BadRequestException('注册审核不能分配系统管理员角色');
      user.primaryDepartmentId = department.id;
      await manager.getRepository(UserRoleEntity).delete({ userId: id });
      await manager
        .getRepository(UserRoleEntity)
        .insert(roles.map((role) => ({ userId: id, roleId: role.id, assignedBy: actor.actorId })));
      user.status = 'ACTIVE';
      user.authVersion += 1;
      await repository.save(user);
      await this.auditService.record(
        {
          action: 'system.user.registration.approved',
          userId: actor.actorId,
          resourceType: 'user',
          resourceId: id,
          ip: actor.ip,
          userAgent: actor.userAgent,
          summary: '审核通过用户注册申请：' + user.displayName,
          metadata: {
            status: 'ACTIVE',
            attempt: user.registrationAttempt,
            registrationSubmittedAt: user.registrationSubmittedAt?.toISOString() ?? null,
            departmentId: department.id,
            departmentName: department.name,
            roleIds: roles.map((role) => role.id),
            roleCodes: roles.map((role) => role.code),
          },
        },
        manager,
      );
    });
    return this.getById(id);
  }

  async rejectRegistration(
    id: string,
    dto: RejectRegistrationDto,
    actor: ActorContext,
  ): Promise<UserDetail> {
    await this.assertSystemAdministrator(actor.actorId);
    if (id === actor.actorId) throw new ForbiddenException('不能审核自己的注册申请');
    const reason = dto.reason?.trim() || null;

    await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(UserEntity);
      const user = await repository.findOne({
        where: { id, deletedAt: IsNull() },
        lock: { mode: 'pessimistic_write' },
      });
      if (!user) throw new NotFoundException('用户不存在');
      if (user.status !== 'PENDING')
        throw new ConflictException('该注册申请已处理或不处于待审核状态');
      const assignments = await manager
        .getRepository(UserRoleEntity)
        .find({ where: { userId: id }, relations: { role: true } });
      user.status = 'REJECTED';
      user.authVersion += 1;
      await repository.save(user);
      await manager
        .getRepository(RefreshTokenEntity)
        .update({ userId: id, revokedAt: IsNull() }, { revokedAt: new Date() });
      await this.auditService.record(
        {
          action: 'system.user.registration.rejected',
          userId: actor.actorId,
          resourceType: 'user',
          resourceId: id,
          ip: actor.ip,
          userAgent: actor.userAgent,
          summary: '拒绝用户注册申请：' + user.displayName,
          metadata: {
            status: 'REJECTED',
            reason,
            rejectionReason: reason,
            attempt: user.registrationAttempt,
            registrationSubmittedAt: user.registrationSubmittedAt?.toISOString() ?? null,
            departmentId: user.primaryDepartmentId,
            roleIds: assignments.map((item) => item.roleId),
            roleCodes: assignments.map((item) => item.role.code),
          },
        },
        manager,
      );
    });
    return this.getById(id);
  }

  async getRegistrationHistory(id: string): Promise<RegistrationHistoryItem[]> {
    await this.getEntity(id);
    const logs = await this.operationLogRepository.find({
      where: {
        resourceId: id,
        action: In([
          'auth.register.succeeded',
          'auth.register.resubmitted',
          'system.user.registration.approved',
          'system.user.registration.rejected',
        ]),
      },
      order: { createdAt: 'ASC' },
    });

    const reviewerIds = [
      ...new Set(
        logs
          .filter((log) => log.userId && log.action.startsWith('system.user.registration.'))
          .map((log) => log.userId as string),
      ),
    ];
    const reviewers = reviewerIds.length
      ? await this.userRepository.find({
          where: { id: In(reviewerIds) },
          select: { id: true, displayName: true, email: true },
        })
      : [];
    const reviewerById = new Map<string, RegistrationHistoryReviewer>(
      reviewers.map((reviewer) => [
        reviewer.id,
        { id: reviewer.id, displayName: reviewer.displayName, email: reviewer.email },
      ]),
    );

    let submissionAttempt = 0;
    return logs.map((log) => {
      const metadata = (log.metadata ?? {}) as Record<string, unknown>;
      const submission =
        log.action === 'auth.register.succeeded' || log.action === 'auth.register.resubmitted';
      if (submission) submissionAttempt += 1;
      const recordedAttempt =
        typeof metadata.attempt === 'number' && Number.isFinite(metadata.attempt)
          ? metadata.attempt
          : null;
      const reason =
        typeof metadata.reason === 'string'
          ? metadata.reason
          : typeof metadata.rejectionReason === 'string'
            ? metadata.rejectionReason
            : null;

      return {
        id: log.id,
        action:
          log.action === 'auth.register.succeeded'
            ? 'SUBMITTED'
            : log.action === 'auth.register.resubmitted'
              ? 'RESUBMITTED'
              : log.action === 'system.user.registration.approved'
                ? 'APPROVED'
                : 'REJECTED',
        attempt: submission ? (recordedAttempt ?? submissionAttempt) : recordedAttempt,
        result: log.result,
        reason,
        summary: log.summary,
        reviewer: log.userId ? (reviewerById.get(log.userId) ?? null) : null,
        createdAt: log.createdAt.toISOString(),
      };
    });
  }

  private async assertSystemAdministrator(
    userId: string,
    message = '仅系统管理员可以审核注册申请',
  ): Promise<void> {
    const assignmentCount = await this.userRoleRepository
      .createQueryBuilder('userRole')
      .innerJoin(RoleEntity, 'role', 'role.id = userRole.roleId')
      .where('userRole.userId = :userId', { userId })
      .andWhere('role.code = :roleCode', { roleCode: SYSTEM_ADMIN_ROLE })
      .andWhere('role.status = :roleStatus', { roleStatus: 'ACTIVE' })
      .getCount();

    if (assignmentCount === 0) {
      throw new ForbiddenException(message);
    }
  }

  private async getEntity(id: string): Promise<UserEntity> {
    const user = await this.userRepository.findOne({
      where: { id, deletedAt: IsNull() },
    });

    if (!user) {
      throw new NotFoundException('用户不存在');
    }

    return user;
  }

  private async assertUnique(options: {
    username?: string;
    email?: string;
    excludeUserId?: string;
  }): Promise<void> {
    if (options.username) {
      const existing = await this.userRepository.findOne({
        where: { username: options.username },
        withDeleted: true,
      });

      if (existing && existing.id !== options.excludeUserId) {
        throw new ConflictException('用户名已被使用');
      }
    }

    if (options.email) {
      const existing = await this.userRepository.findOne({
        where: { email: options.email },
        withDeleted: true,
      });

      if (existing && existing.id !== options.excludeUserId) {
        throw new ConflictException('邮箱已被使用');
      }
    }
  }

  private async validateDepartment(departmentId: string | null): Promise<void> {
    if (!departmentId) {
      return;
    }

    const department = await this.departmentRepository.findOne({
      where: { id: departmentId, deletedAt: IsNull() },
    });

    if (!department) {
      throw new BadRequestException('主部门不存在');
    }

    if (department.status !== 'ACTIVE') {
      throw new BadRequestException('不能选择已停用的组织');
    }
  }

  private async validateRoles(roleIds: string[]): Promise<RoleEntity[]> {
    if (roleIds.length === 0) {
      return [];
    }

    const roles = await this.roleRepository.find({ where: { id: In(roleIds) } });

    if (roles.length !== roleIds.length) {
      throw new BadRequestException('包含不存在的角色');
    }

    const disabled = roles.filter((role) => role.status !== 'ACTIVE');

    if (disabled.length > 0) {
      throw new BadRequestException(`角色已停用：${disabled.map((role) => role.name).join('、')}`);
    }

    return roles;
  }

  private async getSystemAdminRoleId(): Promise<string | null> {
    const role = await this.roleRepository.findOne({ where: { code: SYSTEM_ADMIN_ROLE } });
    return role?.id ?? null;
  }

  private async toUserSummaries(users: UserEntity[]): Promise<UserSummary[]> {
    if (users.length === 0) {
      return [];
    }

    const userIds = users.map((user) => user.id);
    const [userRoles, memberships, graph] = await Promise.all([
      this.userRoleRepository.find({
        where: { userId: In(userIds) },
        relations: { role: true },
      }),
      this.memberRepository.find({
        where: { userId: In(userIds) },
        select: { userId: true, departmentId: true },
      }),
      this.organizationResolver.getGraph(),
    ]);

    const rolesByUser = new Map<string, RoleSummary[]>();
    const teamIdsByUser = new Map<string, string[]>();

    for (const userRole of userRoles) {
      if (!userRole.role) {
        continue;
      }

      const list = rolesByUser.get(userRole.userId) ?? [];
      list.push({
        id: userRole.role.id,
        code: userRole.role.code,
        name: userRole.role.name,
        isSystem: userRole.role.isSystem,
      });
      rolesByUser.set(userRole.userId, list);
    }

    for (const membership of memberships) {
      const list = teamIdsByUser.get(membership.userId) ?? [];
      list.push(membership.departmentId);
      teamIdsByUser.set(membership.userId, list);
    }

    return users.map((user) => {
      const organization = this.organizationResolver.resolve(
        graph,
        user.primaryDepartmentId,
        teamIdsByUser.get(user.id) ?? [],
      );

      return {
        ...this.permissionService.toAuthUser(user),
        primaryDepartment: organization.primaryDepartment
          ? this.permissionService.toDepartmentSummary(organization.primaryDepartment)
          : null,
        teams: organization.teams.map((team) =>
          this.permissionService.toDepartmentSummary(team),
        ),
        roles: (rolesByUser.get(user.id) ?? []).sort((left, right) =>
          left.code.localeCompare(right.code),
        ),
        registrationSubmittedAt: user.registrationSubmittedAt?.toISOString() ?? null,
        registrationAttempt: user.registrationAttempt ?? 0,
      };
    });
  }

  private async resolvePreviousTeamId(departmentId: string | null): Promise<string | null> {
    if (!departmentId) {
      return null;
    }

    const department = await this.departmentRepository.findOne({
      where: { id: departmentId },
    });

    return department?.type === 'TEAM' ? department.id : null;
  }
}
