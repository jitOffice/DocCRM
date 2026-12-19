import { ApiPropertyOptional } from '@nestjs/swagger';
import type { AuditResult } from '@doccrm/shared';
import { IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';

const RESULTS: AuditResult[] = ['SUCCESS', 'FAILURE'];

export class AuditLogQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: '操作类型，支持前缀匹配，例如 system.user.' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  action?: string;

  @ApiPropertyOptional({ description: '操作结果', enum: RESULTS })
  @IsOptional()
  @IsIn(RESULTS)
  result?: AuditResult;

  @ApiPropertyOptional({ description: '操作者用户 ID' })
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiPropertyOptional({ description: '资源类型' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  resourceType?: string;

  @ApiPropertyOptional({ description: '资源 ID' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  resourceId?: string;

  @ApiPropertyOptional({ description: '搜索操作类型、摘要或 traceId' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  keyword?: string;

  @ApiPropertyOptional({ description: '起始时间（ISO 8601）' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}/, { message: '起始时间格式不正确' })
  from?: string;

  @ApiPropertyOptional({ description: '结束时间（ISO 8601）' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}/, { message: '结束时间格式不正确' })
  to?: string;
}
