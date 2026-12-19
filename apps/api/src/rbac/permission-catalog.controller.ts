import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { PermissionItem } from '@doccrm/shared';
import { PermissionCatalogService } from './permission-catalog.service';
import { RequirePermissions } from './permission.decorator';

@ApiTags('系统管理 - 权限字典')
@ApiBearerAuth()
@Controller('admin/permissions')
export class PermissionCatalogController {
  constructor(private readonly permissionCatalogService: PermissionCatalogService) {}

  @Get()
  @RequirePermissions('system:permission:read')
  @ApiOperation({ summary: '查询系统维护的功能权限字典' })
  list(): Promise<PermissionItem[]> {
    return this.permissionCatalogService.list();
  }
}
