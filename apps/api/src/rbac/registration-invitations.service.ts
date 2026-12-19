import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, In, IsNull, type EntityManager } from 'typeorm';
import { RegistrationInvitationEntity } from '../database/entities/registration-invitation.entity';
import { UserEntity } from '../database/entities/user.entity';
import { DepartmentEntity } from '../database/entities/department.entity';
import { RoleEntity } from '../database/entities/role.entity';
import { AuditService } from '../logging/audit.service';
import { OrganizationAccessService } from './organization-access.service';
import { PermissionService } from './permission.service';
import type { ActorContext } from './actor-context';
import type { CreateInvitationDto } from './registration-invitations.controller';
export const invitationHash = (token: string) => createHash('sha256').update(token).digest('hex');
export function assertInvitationValid(
  invite: RegistrationInvitationEntity | null,
): asserts invite is RegistrationInvitationEntity {
  if (!invite || invite.revokedAt || invite.usedAt || invite.expiresAt.getTime() <= Date.now())
    throw new BadRequestException('邀请链接无效、已过期、已撤销或已使用，请联系管理员重新邀请');
}
@Injectable()
export class RegistrationInvitationsService {
  constructor(
    private readonly source: DataSource,
    private readonly access: OrganizationAccessService,
    private readonly audit: AuditService,
    private readonly permissions: PermissionService,
  ) {}
  async create(dto: CreateInvitationDto, actor: ActorContext) {
    await this.access.department(actor.actorId, dto.departmentId);
    await this.access.roles(actor.actorId, dto.roleIds);
    const token = 'inv_' + randomBytes(24).toString('base64url');
    const saved = await this.source.transaction(async (manager) => {
      await this.validateTargets(manager, dto.departmentId, dto.roleIds);
      const repository = manager.getRepository(RegistrationInvitationEntity);
      const invite = await repository.save(
        repository.create({
          tokenHash: invitationHash(token),
          createdBy: actor.actorId,
          departmentId: dto.departmentId,
          roleIds: dto.roleIds,
          expiresAt: new Date(Date.now() + dto.expiresInHours * 3600000),
          revokedAt: null,
          usedAt: null,
          usedBy: null,
        }),
      );
      await this.audit.record(
        {
          action: 'system.invitation.created',
          userId: actor.actorId,
          resourceType: 'invitation',
          resourceId: invite.id,
          ip: actor.ip,
          userAgent: actor.userAgent,
          summary: '创建限时单次成员邀请',
          metadata: {
            departmentId: dto.departmentId,
            roleIds: dto.roleIds,
            expiresAt: invite.expiresAt.toISOString(),
          },
        },
        manager,
      );
      return invite;
    });
    return { id: saved.id, token, expiresAt: saved.expiresAt.toISOString() };
  }
  async list(actorId: string) {
    const ids = await this.access.departmentIds(actorId);
    if (ids !== null && !ids.length) return [];
    const rows = await this.source.getRepository(RegistrationInvitationEntity).find({
      where: ids === null ? {} : { createdBy: actorId, departmentId: In(ids) },
      order: { createdAt: 'DESC' },
      take: 100,
    });
    return rows.map((row) => ({
      id: row.id,
      departmentId: row.departmentId,
      expiresAt: row.expiresAt.toISOString(),
      status: row.revokedAt
        ? '已撤销'
        : row.usedAt
          ? '已使用'
          : row.expiresAt.getTime() <= Date.now()
            ? '已过期'
            : '可使用',
    }));
  }
  async revoke(id: string, actor: ActorContext) {
    await this.source.transaction(async (manager) => {
      const repository = manager.getRepository(RegistrationInvitationEntity);
      const invite = await repository.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!invite) throw new NotFoundException('邀请不存在');
      await this.access.department(actor.actorId, invite.departmentId);
      if (
        invite.createdBy !== actor.actorId &&
        (await this.access.departmentIds(actor.actorId)) !== null
      )
        throw new ForbiddenException('只能撤销自己创建的邀请');
      if (invite.usedAt)
        throw new BadRequestException('邀请已使用，不能撤销注册申请，请在用户管理中审核');
      invite.revokedAt = new Date();
      await repository.save(invite);
      await this.audit.record(
        {
          action: 'system.invitation.revoked',
          userId: actor.actorId,
          resourceType: 'invitation',
          resourceId: id,
          ip: actor.ip,
          userAgent: actor.userAgent,
          summary: '撤销成员邀请',
        },
        manager,
      );
    });
    return { revoked: true };
  }
  async validateTargets(
    manager: EntityManager,
    departmentId: string,
    roleIds: string[],
  ): Promise<void> {
    const department = await manager.getRepository(DepartmentEntity).findOne({
      where: { id: departmentId, status: 'ACTIVE', deletedAt: IsNull() },
      lock: { mode: 'pessimistic_read' },
    });
    const all = await manager
      .getRepository(DepartmentEntity)
      .find({ where: { deletedAt: IsNull() }, select: { id: true, parentId: true, status: true } });
    const byId = new Map(all.map((d) => [d.id, d]));
    let current: string | null = departmentId;
    const seen = new Set<string>();
    while (current) {
      const node = byId.get(current);
      if (!node || node.status !== 'ACTIVE' || seen.has(current))
        throw new BadRequestException('邀请部门或上级组织不可用');
      seen.add(current);
      current = node.parentId;
    }
    const roles = roleIds.length
      ? await manager.getRepository(RoleEntity).find({
          where: { id: In(roleIds), status: 'ACTIVE' },
          lock: { mode: 'pessimistic_read' },
        })
      : [];
    if (
      !department ||
      !roleIds.length ||
      roles.length !== roleIds.length ||
      roles.some((r) => r.code === 'SYS_ADMIN')
    )
      throw new BadRequestException('邀请部门或角色不可用，邀请不能授予系统管理员角色');
  }
  async validate(token: string) {
    const invite = await this.source
      .getRepository(RegistrationInvitationEntity)
      .findOneBy({ tokenHash: invitationHash(token) });
    assertInvitationValid(invite);
    return { valid: true, expiresAt: invite.expiresAt.toISOString() };
  }
  async lockForRegistration(manager: EntityManager, token: string): Promise<void> {
    const invite = await manager.getRepository(RegistrationInvitationEntity).findOne({
      where: { tokenHash: invitationHash(token) },
      lock: { mode: 'pessimistic_write' },
    });
    assertInvitationValid(invite);
  }

  async consume(manager: EntityManager, token: string, userId: string) {
    const repository = manager.getRepository(RegistrationInvitationEntity);
    const invite = await repository.findOne({
      where: { tokenHash: invitationHash(token) },
      lock: { mode: 'pessimistic_write' },
    });
    assertInvitationValid(invite);
    const creator = await manager
      .getRepository(UserEntity)
      .findOneBy({ id: invite.createdBy, status: 'ACTIVE', deletedAt: IsNull() });
    if (!creator) throw new BadRequestException('邀请创建者账号已不可用，请重新邀请');
    if (
      !(await this.permissions.hasAllPermissions(invite.createdBy, [
        'system:user:create',
        'system:role:assign',
      ]))
    )
      throw new BadRequestException('邀请创建者的授权已变化，请重新邀请');
    await this.access.department(invite.createdBy, invite.departmentId);
    await this.access.roles(invite.createdBy, invite.roleIds);
    await this.validateTargets(manager, invite.departmentId, invite.roleIds);
    invite.usedAt = new Date();
    invite.usedBy = userId;
    await repository.save(invite);
    await manager
      .getRepository(UserEntity)
      .update(userId, { primaryDepartmentId: invite.departmentId });
    await this.audit.record(
      {
        action: 'auth.invitation.used',
        userId,
        resourceType: 'invitation',
        resourceId: invite.id,
        summary: '验证邮箱后使用邀请提交待审核注册申请',
        metadata: { departmentId: invite.departmentId },
      },
      manager,
    );
  }
}
