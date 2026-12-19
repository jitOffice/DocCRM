import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuditLogItem, PaginatedData } from '@doccrm/shared';
import { AuditQueryService } from './audit-query.service';
import { AuditLogQueryDto } from './dto/audit.dto';
import { RequirePermissions } from './permission.decorator';

@ApiTags('系统管理 - 审计')
@ApiBearerAuth()
@Controller('admin/audit-logs')
export class AuditController {
  constructor(private readonly auditQueryService: AuditQueryService) {}

  @Get()
  @RequirePermissions('system:audit:read')
  @ApiOperation({ summary: '分页查询操作审计日志' })
  list(@Query() query: AuditLogQueryDto): Promise<PaginatedData<AuditLogItem>> {
    return this.auditQueryService.list(query);
  }
}
