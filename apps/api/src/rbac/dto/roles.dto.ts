import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { DataScopeType, EntityStatus } from '@doccrm/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';

const STATUSES: EntityStatus[] = ['ACTIVE', 'DISABLED'];
const SCOPE_TYPES: DataScopeType[] = ['SELF', 'TEAM', 'DEPARTMENT', 'SHARED', 'ALL'];

export class RoleListQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: '搜索角色编码或名称' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ description: '角色状态', enum: STATUSES })
  @IsOptional()
  @IsIn(STATUSES)
  status?: EntityStatus;
}

export class CreateRoleDto {
  @ApiProperty({ description: '角色编码，大写字母、数字和下划线', example: 'SALES_ASSISTANT' })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : (value as unknown),
  )
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  @Matches(/^[A-Z][A-Z0-9_]*$/, { message: '角色编码必须以字母开头，仅支持大写字母、数字和下划线' })
  code!: string;

  @ApiProperty({ description: '角色名称', example: '销售助理' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  @ApiPropertyOptional({ description: '角色职责说明' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;
}

export class UpdateRoleDto {
  @ApiPropertyOptional({ description: '角色名称' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ description: '角色职责说明' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiPropertyOptional({ description: '角色状态；系统内置角色不可停用', enum: STATUSES })
  @IsOptional()
  @IsIn(STATUSES)
  status?: EntityStatus;
}

export class SetRolePermissionsDto {
  @ApiProperty({ description: '权限编码列表，提交后替换角色全部功能权限', type: [String] })
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  permissionCodes!: string[];
}

export class DataScopeRuleDto {
  @ApiProperty({ description: '业务资源编码', example: 'customer' })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : (value as unknown),
  )
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  @Matches(/^[a-z][a-z0-9_.-]*$/, { message: '资源编码格式不正确' })
  resourceCode!: string;

  @ApiProperty({ description: '业务操作', example: 'read' })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : (value as unknown),
  )
  @IsString()
  @MinLength(2)
  @MaxLength(32)
  @Matches(/^[a-z][a-z0-9_.-]*$/, { message: '操作编码格式不正确' })
  action!: string;

  @ApiProperty({ description: '数据范围类型', enum: SCOPE_TYPES })
  @IsIn(SCOPE_TYPES)
  scopeType!: DataScopeType;

  @ApiPropertyOptional({ description: '部门范围是否包含下级部门', default: false })
  @IsOptional()
  @IsBoolean()
  includeDescendants?: boolean;
}

export class SetRoleDataScopesDto {
  @ApiProperty({
    description: '数据范围规则列表，提交后替换角色全部规则',
    type: [DataScopeRuleDto],
  })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DataScopeRuleDto)
  scopes!: DataScopeRuleDto[];
}

export class RoleListQueryWithIdDto extends PaginationQueryDto {}
