import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { DepartmentType, EntityStatus } from '@doccrm/shared';
import { Transform } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const DEPARTMENT_TYPES: DepartmentType[] = ['COMPANY', 'DEPARTMENT', 'TEAM'];
const STATUSES: EntityStatus[] = ['ACTIVE', 'DISABLED'];

export class DepartmentListQueryDto {
  @ApiPropertyOptional({ description: '返回形式', enum: ['tree', 'flat'], default: 'tree' })
  @IsOptional()
  @IsIn(['tree', 'flat'])
  format?: 'tree' | 'flat';

  @ApiPropertyOptional({ description: '按名称或编码搜索' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ description: '按状态筛选', enum: STATUSES })
  @IsOptional()
  @IsIn(STATUSES)
  status?: EntityStatus;
}

export class CreateDepartmentDto {
  @ApiPropertyOptional({ description: '上级组织；公司必须为空' })
  @IsOptional()
  @IsUUID()
  parentId?: string | null;

  @ApiProperty({ description: '组织名称', example: '华东销售部' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  @ApiProperty({ description: '组织编码，全局唯一', example: 'SALES_EAST' })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : (value as unknown),
  )
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  @Matches(/^[A-Z][A-Z0-9_]*$/, { message: '编码必须以字母开头，仅支持大写字母、数字和下划线' })
  code!: string;

  @ApiProperty({ description: '组织类型', enum: DEPARTMENT_TYPES })
  @IsIn(DEPARTMENT_TYPES)
  type!: DepartmentType;

  @ApiPropertyOptional({ description: '描述' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiPropertyOptional({ description: '排序值，越小越靠前', default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @ApiPropertyOptional({ description: '负责人用户 ID' })
  @IsOptional()
  @IsUUID()
  leaderId?: string | null;
}

export class UpdateDepartmentDto {
  @ApiPropertyOptional({ description: '上级组织 ID；传 null 表示调整为根节点' })
  @IsOptional()
  @IsUUID()
  parentId?: string | null;

  @ApiPropertyOptional({ description: '组织名称' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ description: '组织编码' })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : (value as unknown),
  )
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  @Matches(/^[A-Z][A-Z0-9_]*$/, { message: '编码必须以字母开头，仅支持大写字母、数字和下划线' })
  code?: string;

  @ApiPropertyOptional({ description: '描述' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiPropertyOptional({ description: '排序值' })
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @ApiPropertyOptional({ description: '负责人用户 ID' })
  @IsOptional()
  @IsUUID()
  leaderId?: string | null;
}

export class AddDepartmentMembersDto {
  @ApiProperty({ description: '要加入团队的成员用户 ID 列表', type: [String] })
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  userIds!: string[];
}
