import type { DepartmentType, EntityStatus } from '@doccrm/shared';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DepartmentEntity } from '../database/entities/department.entity';

export interface OrganizationNode {
  id: string;
  parentId: string | null;
  name: string;
  code: string;
  type: DepartmentType;
  status: EntityStatus;
  sortOrder: number;
}

export interface ResolvedOrganization {
  selected: OrganizationNode | null;
  company: OrganizationNode | null;
  primaryDepartment: OrganizationNode | null;
  teams: OrganizationNode[];
}

@Injectable()
export class OrganizationResolverService {
  constructor(
    @InjectRepository(DepartmentEntity)
    private readonly repository: Repository<DepartmentEntity>,
  ) {}

  async getGraph(): Promise<Map<string, OrganizationNode>> {
    const rows = await this.repository.find();
    return new Map(rows.map((row) => [row.id, this.toNode(row)]));
  }

  resolve(
    graph: Map<string, OrganizationNode>,
    selectedId: string | null | undefined,
    membershipTeamIds: Iterable<string> = [],
  ): ResolvedOrganization {
    const selected = selectedId ? (graph.get(selectedId) ?? null) : null;
    const teams = new Map<string, OrganizationNode>();

    for (const teamId of membershipTeamIds) {
      const team = graph.get(teamId);

      if (team?.type === 'TEAM') {
        teams.set(team.id, team);
      }
    }

    if (selected?.type === 'TEAM') {
      teams.set(selected.id, selected);
    }

    return {
      selected,
      company: selected ? this.closest(graph, selected, (node) => node.type === 'COMPANY') : null,
      primaryDepartment: selected
        ? this.closest(graph, selected, (node) => node.type === 'DEPARTMENT')
        : null,
      teams: [...teams.values()].sort(
        (left, right) =>
          left.sortOrder - right.sortOrder || left.name.localeCompare(right.name, 'zh-CN'),
      ),
    };
  }

  private closest(
    graph: Map<string, OrganizationNode>,
    start: OrganizationNode,
    matches: (node: OrganizationNode) => boolean,
  ): OrganizationNode | null {
    const visited = new Set<string>();
    let current: OrganizationNode | undefined = start;

    while (current && !visited.has(current.id)) {
      if (matches(current)) {
        return current;
      }

      if (current.type === 'COMPANY') {
        return null;
      }

      visited.add(current.id);
      current = current.parentId ? graph.get(current.parentId) : undefined;
    }

    return null;
  }

  private toNode(row: DepartmentEntity): OrganizationNode {
    return {
      id: row.id,
      parentId: row.parentId,
      name: row.name,
      code: row.code,
      type: row.type,
      status: row.status,
      sortOrder: row.sortOrder,
    };
  }
}
