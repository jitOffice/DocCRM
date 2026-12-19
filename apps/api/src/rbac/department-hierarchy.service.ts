import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { DepartmentEntity } from '../database/entities/department.entity';

export interface DepartmentSnapshot {
  id: string;
  parentId: string | null;
  name: string;
  code: string;
  type: DepartmentEntity['type'];
  status: DepartmentEntity['status'];
}

@Injectable()
export class DepartmentHierarchyService {
  constructor(
    @InjectRepository(DepartmentEntity)
    private readonly repository: Repository<DepartmentEntity>,
  ) {}

  async getActiveDepartmentIds(): Promise<Set<string>> {
    const rows = await this.repository.find({
      where: { status: 'ACTIVE', deletedAt: IsNull() },
      select: { id: true },
    });

    return new Set(rows.map((row) => row.id));
  }

  async getDescendantIds(departmentIds: string[], activeOnly = false): Promise<Set<string>> {
    if (departmentIds.length === 0) {
      return new Set();
    }

    const rows = await this.repository.find({
      where: {
        deletedAt: IsNull(),
        ...(activeOnly ? { status: 'ACTIVE' as const } : {}),
      },
      select: { id: true, parentId: true },
    });
    const childrenByParent = new Map<string, string[]>();

    for (const row of rows) {
      if (!row.parentId) {
        continue;
      }

      const children = childrenByParent.get(row.parentId) ?? [];
      children.push(row.id);
      childrenByParent.set(row.parentId, children);
    }

    const result = new Set<string>();
    const queue = [...departmentIds];

    while (queue.length > 0) {
      const current = queue.shift() as string;

      if (result.has(current)) {
        continue;
      }

      result.add(current);

      for (const childId of childrenByParent.get(current) ?? []) {
        if (!result.has(childId)) {
          queue.push(childId);
        }
      }
    }

    return result;
  }

  async getAncestorIds(departmentId: string): Promise<string[]> {
    const rows = await this.repository.find({
      where: { deletedAt: IsNull() },
      select: { id: true, parentId: true },
    });
    const parentById = new Map(rows.map((row) => [row.id, row.parentId]));
    const result: string[] = [];
    const seen = new Set<string>();
    let current = parentById.get(departmentId) ?? null;

    while (current && !seen.has(current)) {
      seen.add(current);
      result.push(current);
      current = parentById.get(current) ?? null;
    }

    return result;
  }

  async getDepartmentsByIds(ids: string[]): Promise<DepartmentEntity[]> {
    if (ids.length === 0) {
      return [];
    }

    return this.repository.find({
      where: { id: In(ids), deletedAt: IsNull() },
    });
  }

  async getSnapshots(ids: string[]): Promise<DepartmentSnapshot[]> {
    const departments = await this.getDepartmentsByIds(ids);

    return departments.map((department) => ({
      id: department.id,
      parentId: department.parentId,
      name: department.name,
      code: department.code,
      type: department.type,
      status: department.status,
    }));
  }
}
