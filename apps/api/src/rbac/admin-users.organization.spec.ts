import type { DepartmentType } from '@doccrm/shared';
import { AdminUsersService } from './admin-users.service';
import type { ActorContext } from './actor-context';
import { DepartmentMemberEntity } from '../database/entities/department-member.entity';
import { DepartmentEntity } from '../database/entities/department.entity';
import { UserEntity } from '../database/entities/user.entity';
import { OrganizationResolverService } from './organization-resolver.service';

const actor: ActorContext = { actorId: 'actor', ip: null, userAgent: null };

function department(
  id: string,
  type: DepartmentType,
  parentId: string | null = null,
  overrides: Partial<DepartmentEntity> = {},
): DepartmentEntity {
  return {
    id,
    parentId,
    name: id,
    code: id.toUpperCase(),
    type,
    status: 'ACTIVE',
    sortOrder: 0,
    ...overrides,
  } as DepartmentEntity;
}

function user(overrides: Partial<UserEntity> = {}): UserEntity {
  return {
    id: 'user-1',
    username: 'member',
    email: 'member@example.com',
    displayName: '成员',
    phone: null,
    primaryDepartmentId: null,
    status: 'ACTIVE',
    authVersion: 0,
    lastLoginAt: null,
    registrationSubmittedAt: null,
    registrationAttempt: 0,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  } as UserEntity;
}

function createService(
  departments: DepartmentEntity[],
  memberships: Array<{ userId: string; departmentId: string }> = [],
) {
  const userRepository = {
    findOne: jest.fn(),
    save: jest.fn(async (value: UserEntity) => value),
  };
  const userRoleRepository = { find: jest.fn().mockResolvedValue([]) };
  const roleRepository = {};
  const departmentRepository = {
    find: jest.fn().mockResolvedValue(departments),
    findOne: jest.fn(async ({ where }: { where: { id: string } }) => {
      const found = departments.find((item) => item.id === where.id) ?? null;
      return found;
    }),
  };
  const memberRepository = {
    find: jest.fn().mockResolvedValue(memberships),
    delete: jest.fn(),
  };
  const refreshTokenRepository = {};
  const operationLogRepository = {};
  const dataSource = { transaction: jest.fn() };
  const passwordService = {};
  const permissionService = {
    toAuthUser: (value: UserEntity) => ({
      id: value.id,
      username: value.username,
      email: value.email,
      displayName: value.displayName,
      phone: value.phone,
      status: value.status,
      primaryDepartmentId: value.primaryDepartmentId,
      lastLoginAt: value.lastLoginAt ? value.lastLoginAt.toISOString() : null,
      createdAt: value.createdAt.toISOString(),
    }),
    toDepartmentSummary: (
      value: Pick<DepartmentEntity, 'id' | 'name' | 'code' | 'type' | 'parentId' | 'status'>,
    ) => ({
      id: value.id,
      name: value.name,
      code: value.code,
      type: value.type,
      parentId: value.parentId,
      status: value.status,
    }),
  };
  const auditService = { record: jest.fn() };
  const jitwordSessions = { revokeForUser: jest.fn() };
  const resetCredentials = {};
  const resolver = new OrganizationResolverService(departmentRepository as never);
  const service = new AdminUsersService(
    userRepository as never,
    userRoleRepository as never,
    roleRepository as never,
    departmentRepository as never,
    memberRepository as never,
    refreshTokenRepository as never,
    operationLogRepository as never,
    dataSource as never,
    passwordService as never,
    permissionService as never,
    auditService as never,
    jitwordSessions as never,
    resetCredentials as never,
    resolver,
  );

  return {
    service,
    userRepository,
    departmentRepository,
    memberRepository,
    dataSource,
    auditService,
    jitwordSessions,
  };
}

describe('AdminUsersService organization summaries', () => {
  it('shows the parent department and the selected team for a team primary node', async () => {
    const departments = [
      department('company', 'COMPANY'),
      department('department', 'DEPARTMENT', 'company'),
      department('team', 'TEAM', 'department', { sortOrder: 0 }),
      department('other-team', 'TEAM', 'department', { sortOrder: 1 }),
    ];
    const { service } = createService(departments, [
      { userId: 'user-1', departmentId: 'other-team' },
    ]);

    const [summary] = await service.toSummaries([user({ primaryDepartmentId: 'team' })]);

    expect(summary.primaryDepartment?.id).toBe('department');
    expect(summary.teams.map((team) => team.id)).toEqual(['team', 'other-team']);
  });

  it('does not present a company or an orphan team as a department', async () => {
    const departments = [department('company', 'COMPANY'), department('team', 'TEAM', 'company')];
    const { service } = createService(departments);

    const [companySummary, teamSummary] = await service.toSummaries([
      user({ id: 'company-user', primaryDepartmentId: 'company' }),
      user({ id: 'team-user', primaryDepartmentId: 'team' }),
    ]);

    expect(companySummary.primaryDepartment).toBeNull();
    expect(companySummary.teams).toEqual([]);
    expect(teamSummary.primaryDepartment).toBeNull();
    expect(teamSummary.teams.map((team) => team.id)).toEqual(['team']);
  });

  it('removes the previous primary team membership when the organization changes', async () => {
    const departments = [
      department('company', 'COMPANY'),
      department('department', 'DEPARTMENT', 'company'),
      department('team-old', 'TEAM', 'department'),
    ];
    const { service, userRepository, memberRepository, dataSource, jitwordSessions } =
      createService(departments);
    const existing = user({ primaryDepartmentId: 'team-old' });
    userRepository.findOne.mockResolvedValue(existing);
    dataSource.transaction.mockImplementation(
      async (callback: (manager: unknown) => Promise<void>) =>
        callback({
          getRepository: (entity: unknown) => {
            if (entity === UserEntity) return { save: jest.fn(async (value: UserEntity) => value) };
            if (entity === DepartmentMemberEntity) return memberRepository;
            throw new Error('Unexpected repository');
          },
        }),
    );

    await service.update('user-1', { primaryDepartmentId: 'department' }, actor);

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(memberRepository.delete).toHaveBeenCalledWith({
      departmentId: 'team-old',
      userId: 'user-1',
    });
    expect(existing.primaryDepartmentId).toBe('department');
    expect(jitwordSessions.revokeForUser).toHaveBeenCalledWith(
      'user-1',
      'USER_PRIMARY_DEPARTMENT_CHANGED',
    );
  });

  it('keeps the primary team membership when the organization is unchanged', async () => {
    const departments = [
      department('company', 'COMPANY'),
      department('department', 'DEPARTMENT', 'company'),
      department('team', 'TEAM', 'department'),
    ];
    const { service, userRepository, memberRepository, dataSource } = createService(departments);
    userRepository.findOne.mockResolvedValue(user({ primaryDepartmentId: 'team' }));

    await service.update('user-1', { displayName: '新名字' }, actor);

    expect(dataSource.transaction).not.toHaveBeenCalled();
    expect(memberRepository.delete).not.toHaveBeenCalled();
  });
});
