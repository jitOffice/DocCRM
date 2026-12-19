import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { PermissionItem } from '@doccrm/shared';
import { Repository } from 'typeorm';
import { PermissionEntity } from '../database/entities/permission.entity';

@Injectable()
export class PermissionCatalogService {
  constructor(
    @InjectRepository(PermissionEntity)
    private readonly permissionRepository: Repository<PermissionEntity>,
  ) {}

  async list(): Promise<PermissionItem[]> {
    const permissions = await this.permissionRepository.find({
      order: { module: 'ASC', code: 'ASC' },
    });

    return permissions.map((permission) => ({
      id: permission.id,
      code: permission.code,
      name: permission.name,
      module: permission.module,
      action: permission.action,
      description: permission.description,
      status: permission.status,
    }));
  }
}
