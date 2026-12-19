import { PasswordField } from '../../users/password-rules';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { UserStatus } from '@doccrm/shared';
import { Transform } from 'class-transformer';
import {
  ArrayUnique,
  IsBoolean,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';

const USER_STATUSES: UserStatus[] = ['PENDING', 'ACTIVE', 'REJECTED', 'DISABLED', 'LOCKED'];

export class UserListQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: '搜索用户名、姓名、邮箱或手机号' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ description: '用户状态', enum: USER_STATUSES })
  @IsOptional()
  @IsIn(USER_STATUSES)
  status?: UserStatus;

  @ApiPropertyOptional({ description: '按主部门或团队筛选' })
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @ApiPropertyOptional({ description: '按角色筛选' })
  @IsOptional()
  @IsUUID()
  roleId?: string;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' ? true : value === false || value === 'false' ? false : value)
  @IsBoolean()
  includeDescendants?: boolean;
}

export class CreateUserDto {
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  roleIds?: string[];

  @IsOptional()
  @IsIn(['ACTIVE', 'DISABLED'])
  status?: 'ACTIVE' | 'DISABLED';

  @ApiProperty({ description: '用户名', example: 'zhangsan' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '用户名必须是字符串' })
  @MinLength(3, { message: '用户名至少 3 个字符' })
  @MaxLength(64, { message: '用户名不能超过 64 个字符' })
  @Matches(/^[a-zA-Z][a-zA-Z0-9._-]*$/, {
    message: '用户名必须以字母开头，只能包含字母、数字、点、下划线和短横线',
  })
  username!: string;

  @ApiProperty({ description: '登录邮箱', example: 'zhangsan@doccrm.com' })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : (value as unknown),
  )
  @IsEmail({}, { message: '请输入有效的邮箱地址' })
  @MaxLength(191, { message: '邮箱长度不能超过 191 个字符' })
  email!: string;

  @ApiProperty({ description: '姓名', example: '张三' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '姓名必须是字符串' })
  @MinLength(1, { message: '姓名不能为空' })
  @MaxLength(100, { message: '姓名不能超过 100 个字符' })
  displayName!: string;

  @ApiProperty({ description: '初始密码（Argon2id 哈希存储）', minLength: 12, maxLength: 128 })
  @IsString({ message: '密码必须是字符串' })
  @MinLength(12, { message: '密码长度至少为 12 位' })
  @MaxLength(128, { message: '密码长度不能超过 128 位' })
  password!: string;

  @ApiPropertyOptional({ description: '手机号', example: '13800138000' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string | null;

  @ApiPropertyOptional({ description: '主部门 ID' })
  @IsOptional()
  @IsUUID()
  primaryDepartmentId?: string | null;
}

export class ResetUserPasswordDto {
  @ApiProperty({ description: '新密码', minLength: 12, maxLength: 128, writeOnly: true })
  @PasswordField('新密码')
  newPassword!: string;
}

export class UpdateUserDto {
  @ApiPropertyOptional({ description: '用户名' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(3)
  @MaxLength(64)
  @Matches(/^[a-zA-Z][a-zA-Z0-9._-]*$/, {
    message: '用户名必须以字母开头，只能包含字母、数字、点、下划线和短横线',
  })
  username?: string;

  @ApiPropertyOptional({ description: '登录邮箱' })
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : (value as unknown),
  )
  @IsEmail({}, { message: '请输入有效的邮箱地址' })
  @MaxLength(191)
  email?: string;

  @ApiPropertyOptional({ description: '姓名' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  displayName?: string;

  @ApiPropertyOptional({ description: '手机号' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string | null;

  @ApiPropertyOptional({ description: '主部门 ID，传 null 表示取消主部门' })
  @IsOptional()
  @IsUUID()
  primaryDepartmentId?: string | null;
}

export class AssignUserRolesDto {
  @ApiProperty({ description: '角色 ID 列表，提交后替换用户全部角色', type: [String] })
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  roleIds!: string[];
}

export class RejectRegistrationDto {
  @ApiPropertyOptional({ description: '拒绝原因，最多 500 个字符', maxLength: 500 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '拒绝原因必须是字符串' })
  @MaxLength(500, { message: '拒绝原因不能超过 500 个字符' })
  reason?: string;
}

export class ApproveRegistrationDto {
  @ApiProperty({ description: '审核后所属主部门' })
  @IsUUID('4', { message: '请选择有效的主部门' })
  primaryDepartmentId!: string;

  @ApiProperty({ description: '审核后分配的启用角色', type: [String] })
  @IsArray({ message: '请选择有效角色' })
  @ArrayMinSize(1, { message: '请至少选择一个启用角色' })
  @ArrayUnique({ message: '不能重复选择角色' })
  @IsUUID('4', { each: true, message: '请选择有效角色' })
  roleIds!: string[];
}
