import type { DepartmentType, EntityStatus } from '@doccrm/shared';
import { DepartmentEntity } from '../database/entities/department.entity';
import { OrganizationNode, OrganizationResolverService } from './organization-resolver.service';

function node(
  id: string,
  type: DepartmentType,
  parentId: string | null = null,
  overrides: Partial<OrganizationNode> = {},
): OrganizationNode {
  return {
    id,
    parentId,
    name: id,
    code: id.toUpperCase(),
    type,
    status: 'ACTIVE' as EntityStatus,
    sortOrder: 0,
    ...overrides,
  };
}

function graph(...nodes: OrganizationNode[]): Map<string, OrganizationNode> {
  return new Map(nodes.map((item) => [item.id, item]));
}

describe('OrganizationResolverService', () => {
  let service: OrganizationResolverService;

  beforeEach(() => {
    service = new OrganizationResolverService({} as never);
  });

  it('resolves a company selection without inventing a department or team', () => {
    const company = node('company', 'COMPANY');
    const department = node('department', 'DEPARTMENT', company.id);
    const team = node('team', 'TEAM', department.id);

    const result = service.resolve(graph(company, department, team), company.id);

    expect(result.selected?.id).toBe(company.id);
    expect(result.company?.id).toBe(company.id);
    expect(result.primaryDepartment).toBeNull();
    expect(result.teams).toEqual([]);
  });

  it('resolves a department selection as the primary department and keeps teams empty', () => {
    const company = node('company', 'COMPANY');
    const department = node('department', 'DEPARTMENT', company.id);
    const team = node('team', 'TEAM', department.id);

    const result = service.resolve(graph(company, department, team), department.id);

    expect(result.selected?.id).toBe(department.id);
    expect(result.company?.id).toBe(company.id);
    expect(result.primaryDepartment?.id).toBe(department.id);
    expect(result.teams).toEqual([]);
  });

  it('resolves a team selection to its parent department and the selected team', () => {
    const company = node('company', 'COMPANY');
    const department = node('department', 'DEPARTMENT', company.id);
    const team = node('team', 'TEAM', department.id);

    const result = service.resolve(graph(company, department, team), team.id);

    expect(result.selected?.id).toBe(team.id);
    expect(result.company?.id).toBe(company.id);
    expect(result.primaryDepartment?.id).toBe(department.id);
    expect(result.teams.map((item) => item.id)).toEqual([team.id]);
  });

  it('finds the closest department through multi-level departments and teams', () => {
    const company = node('company', 'COMPANY');
    const first = node('first', 'DEPARTMENT', company.id);
    const second = node('second', 'DEPARTMENT', first.id);
    const parentTeam = node('parent-team', 'TEAM', second.id);
    const childTeam = node('child-team', 'TEAM', parentTeam.id);

    const result = service.resolve(
      graph(company, first, second, parentTeam, childTeam),
      childTeam.id,
    );

    expect(result.primaryDepartment?.id).toBe(second.id);
    expect(result.company?.id).toBe(company.id);
    expect(result.teams.map((item) => item.id)).toEqual([childTeam.id]);
  });

  it('keeps a team without a department ancestor visible without guessing a department', () => {
    const company = node('company', 'COMPANY');
    const team = node('team', 'TEAM', company.id);

    const result = service.resolve(graph(company, team), team.id);

    expect(result.primaryDepartment).toBeNull();
    expect(result.company?.id).toBe(company.id);
    expect(result.teams.map((item) => item.id)).toEqual([team.id]);
  });

  it('handles missing, deleted and broken parent references without throwing', () => {
    const team = node('team', 'TEAM', 'missing-parent');
    const missing = service.resolve(graph(team), 'not-found');
    const broken = service.resolve(graph(team), team.id);

    expect(missing.selected).toBeNull();
    expect(missing.primaryDepartment).toBeNull();
    expect(broken.primaryDepartment).toBeNull();
    expect(broken.company).toBeNull();
    expect(broken.teams.map((item) => item.id)).toEqual([team.id]);
  });

  it('terminates on a cyclic parent chain', () => {
    const first = node('first', 'DEPARTMENT', 'second');
    const second = node('second', 'DEPARTMENT', 'first');
    const team = node('team', 'TEAM', first.id);

    const result = service.resolve(graph(first, second, team), team.id);

    expect(result.primaryDepartment?.id).toBe(first.id);
    expect(result.teams.map((item) => item.id)).toEqual([team.id]);
  });

  it('keeps a disabled department resolvable for historical assignments', () => {
    const company = node('company', 'COMPANY');
    const department = node('department', 'DEPARTMENT', company.id, { status: 'DISABLED' });
    const team = node('team', 'TEAM', department.id);

    const result = service.resolve(graph(company, department, team), team.id);

    expect(result.primaryDepartment?.id).toBe(department.id);
    expect(result.primaryDepartment?.status).toBe('DISABLED');
  });

  it('unions the selected team with explicit memberships without duplicates', () => {
    const company = node('company', 'COMPANY');
    const department = node('department', 'DEPARTMENT', company.id);
    const team = node('team', 'TEAM', department.id, { sortOrder: 2 });
    const other = node('other-team', 'TEAM', department.id, { sortOrder: 1 });

    const result = service.resolve(graph(company, department, team, other), team.id, [
      team.id,
      other.id,
      other.id,
    ]);

    expect(result.teams.map((item) => item.id)).toEqual([other.id, team.id]);
  });

  it('loads a graph that excludes soft-deleted departments', async () => {
    const repository = {
      find: jest.fn().mockResolvedValue([
        {
          id: 'company',
          parentId: null,
          name: '企业',
          code: 'CORP',
          type: 'COMPANY',
          status: 'ACTIVE',
          sortOrder: 0,
        },
      ] as DepartmentEntity[]),
    };
    const withRepository = new OrganizationResolverService(repository as never);

    const result = await withRepository.getGraph();

    expect(repository.find).toHaveBeenCalled();
    expect(result.get('company')?.name).toBe('企业');
  });
});
