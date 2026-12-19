import { AuditService } from '../logging/audit.service';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { DataSource, IsNull } from 'typeorm';
import { DepartmentEntity } from '../database/entities/department.entity';
import { UserEntity } from '../database/entities/user.entity';
import { DepartmentMemberEntity } from '../database/entities/department-member.entity';
import { PermissionService } from './permission.service';
import { DepartmentHierarchyService } from './department-hierarchy.service';

// System governance grants remain unchanged. Non-system administrators are limited to
// their existing primary department, teams and departments they lead, including descendants.
@Injectable()
export class OrganizationAccessService {
  constructor(
    private readonly source: DataSource,
    private readonly permissions: PermissionService,
    private readonly hierarchy: DepartmentHierarchyService,
    private readonly audit: AuditService,
  ) {}
  async departmentIds(actorId: string): Promise<string[] | null> {
    if ((await this.permissions.getRoleSummaries(actorId)).some((r) => r.code === 'SYS_ADMIN'))
      return null;
    const [user, memberships, led] = await Promise.all([
      this.source.getRepository(UserEntity).findOneBy({ id: actorId, deletedAt: IsNull() }),
      this.source.getRepository(DepartmentMemberEntity).findBy({ userId: actorId }),
      this.source
        .getRepository(DepartmentEntity)
        .findBy({ leaderId: actorId, deletedAt: IsNull(), status: 'ACTIVE' }),
    ]);
    const roots = [
      ...new Set(
        [
          user?.primaryDepartmentId,
          ...memberships.map((m) => m.departmentId),
          ...led.map((d) => d.id),
        ].filter((v): v is string => !!v),
      ),
    ];
    const active = await this.hierarchy.getActiveDepartmentIds();
    return [
      ...(await this.hierarchy.getDescendantIds(
        roots.filter((id) => active.has(id)),
        true,
      )),
    ];
  }
  async department(actorId: string, id: string | null | undefined): Promise<void> {
    const ids = await this.departmentIds(actorId);
    if (ids !== null && (!id || !ids.includes(id)))
      await this.denied(actorId, 'department', id ?? null);
  }
  async user(actorId: string, userId: string, write = false): Promise<void> {
    const ids = await this.departmentIds(actorId);
    if (ids === null) return;
    const [user, memberships, roles] = await Promise.all([
      this.source.getRepository(UserEntity).findOneBy({ id: userId, deletedAt: IsNull() }),
      this.source.getRepository(DepartmentMemberEntity).findBy({ userId }),
      this.permissions.getRoleSummaries(userId),
    ]);
    const departments = [
      user?.primaryDepartmentId,
      ...memberships.map((m) => m.departmentId),
    ].filter((v): v is string => !!v);
    if (
      !user ||
      !departments.some((id) => ids.includes(id)) ||
      (write &&
        (departments.some((id) => !ids.includes(id)) || roles.some((r) => r.code === 'SYS_ADMIN')))
    )
      await this.denied(actorId, 'user', userId);
  }
  async roles(actorId: string, roleIds: string[]): Promise<void> {
    const own = await this.permissions.getRoleSummaries(actorId);
    if (own.some((r) => r.code === 'SYS_ADMIN')) return;
    if (roleIds.some((id) => !own.some((r) => r.id === id)))
      await this.denied(actorId, 'role', null);
  }
  private async denied(
    actorId: string,
    resourceType: string,
    resourceId: string | null,
  ): Promise<never> {
    await this.audit.record({
      action: 'authz.organization.denied',
      userId: actorId,
      resourceType,
      resourceId,
      result: 'FAILURE',
      summary: '拒绝超出组织或角色授权范围的管理请求',
    });
    throw new ForbiddenException('目标不在当前账号的组织或角色管理范围内');
  }
}
