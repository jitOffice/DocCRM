import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '../common/dto/pagination.dto';

export class CrmListDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString({ message: '请输入有效文本' })
  @MaxLength(191, { message: '输入内容超过允许长度' })
  q?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString({ message: '请输入有效文本' })
  @MaxLength(32, { message: '输入内容超过允许长度' })
  status?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString({ message: '请输入有效文本' })
  @MaxLength(32, { message: '输入内容超过允许长度' })
  stage?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('all', { message: '请选择有效的关联记录' })
  customerId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('all', { message: '请选择有效的关联记录' })
  leadId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('all', { message: '请选择有效的关联记录' })
  opportunityId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('all', { message: '请选择有效的关联记录' })
  contactId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('all', { message: '请选择有效的关联记录' })
  ownerId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('all', { message: '请选择有效的关联记录' })
  taskId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['createdAt', 'updatedAt', 'name'], { message: '请选择有效的业务状态或选项' })
  sortBy: 'createdAt' | 'updatedAt' | 'name' = 'createdAt';
  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['ASC', 'DESC'], { message: '请选择有效的业务状态或选项' })
  order: 'ASC' | 'DESC' = 'DESC';
}
export class CreateCustomerDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('all', { message: '请选择有效的关联记录' })
  ownerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('all', { message: '请选择有效的关联记录' }) teamId?:
    string | null;
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MinLength(1, { message: '必填信息不能为空' })
  @MaxLength(191, { message: '输入内容超过允许长度' })
  name!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(100, { message: '输入内容超过允许长度' })
  shortName?: string | null;
  @ApiPropertyOptional({ enum: ['ENTERPRISE', 'PARTNER', 'GOVERNMENT', 'OTHER'] })
  @IsOptional()
  @IsIn(['ENTERPRISE', 'PARTNER', 'GOVERNMENT', 'OTHER'], { message: '请选择有效的业务状态或选项' })
  customerType?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(100, { message: '输入内容超过允许长度' })
  industry?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(40, { message: '输入内容超过允许长度' })
  scale?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(100, { message: '输入内容超过允许长度' })
  region?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(500, { message: '输入内容超过允许长度' })
  address?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(500, { message: '输入内容超过允许长度' })
  website?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(100, { message: '输入内容超过允许长度' })
  source?: string | null;
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE', 'PROSPECT'] })
  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE', 'PROSPECT'], { message: '请选择有效的业务状态或选项' })
  status?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(10000, { message: '输入内容超过允许长度' })
  description?: string | null;
}
export class UpdateCustomerDto extends PartialType(CreateCustomerDto) {}
export class CreateContactDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('all', { message: '请选择有效的关联记录' })
  ownerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('all', { message: '请选择有效的关联记录' }) teamId?:
    string | null;
  @ApiProperty() @IsUUID('all', { message: '请选择有效的关联记录' }) customerId!: string;
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MinLength(1, { message: '必填信息不能为空' })
  @MaxLength(100, { message: '输入内容超过允许长度' })
  name!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(20, { message: '输入内容超过允许长度' })
  gender?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(100, { message: '输入内容超过允许长度' })
  position?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(100, { message: '输入内容超过允许长度' })
  departmentName?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(32, { message: '输入内容超过允许长度' })
  phone?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(191, { message: '输入内容超过允许长度' })
  @IsEmail({}, { message: '请输入有效邮箱' })
  email?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(100, { message: '输入内容超过允许长度' })
  wechat?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(100, { message: '输入内容超过允许长度' })
  decisionRole?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean({ message: '请选择有效的选项' })
  isPrimary?: boolean;
}
export class UpdateContactDto extends PartialType(CreateContactDto) {}
export class CreateLeadDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('all', { message: '请选择有效的关联记录' })
  ownerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('all', { message: '请选择有效的关联记录' }) teamId?:
    string | null;
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MinLength(1, { message: '必填信息不能为空' })
  @MaxLength(191, { message: '输入内容超过允许长度' })
  name!: string;
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MinLength(1, { message: '必填信息不能为空' })
  @MaxLength(191, { message: '输入内容超过允许长度' })
  companyName!: string;
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MinLength(1, { message: '必填信息不能为空' })
  @MaxLength(100, { message: '输入内容超过允许长度' })
  contactName!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(32, { message: '输入内容超过允许长度' })
  phone?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(191, { message: '输入内容超过允许长度' })
  @IsEmail({}, { message: '请输入有效邮箱' })
  email?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(100, { message: '输入内容超过允许长度' })
  source?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(100, { message: '输入内容超过允许长度' })
  industry?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString({ message: '请输入有效文本' })
  @Matches(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/, { message: '金额须为非负数，最多两位小数' })
  estimatedAmount?: string;
  @ApiPropertyOptional({ enum: ['NEW', 'ASSIGNED', 'FOLLOWING', 'QUALIFIED', 'INVALID'] })
  @IsOptional()
  @IsIn(['NEW', 'ASSIGNED', 'FOLLOWING', 'QUALIFIED', 'INVALID'], {
    message: '请选择有效的业务状态或选项',
  })
  status?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(10000, { message: '输入内容超过允许长度' })
  qualification?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString({ strict: true }, { message: '请输入有效日期' })
  nextFollowUpAt?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(10000, { message: '输入内容超过允许长度' })
  description?: string | null;
}
export class UpdateLeadDto extends PartialType(CreateLeadDto) {}
export class CreateOpportunityDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('all', { message: '请选择有效的关联记录' })
  ownerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('all', { message: '请选择有效的关联记录' }) teamId?:
    string | null;
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MinLength(1, { message: '必填信息不能为空' })
  @MaxLength(191, { message: '输入内容超过允许长度' })
  name!: string;
  @ApiProperty() @IsUUID('all', { message: '请选择有效的关联记录' }) customerId!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('all', { message: '请选择有效的关联记录' })
  primaryContactId?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString({ message: '请输入有效文本' })
  @Matches(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/, { message: '金额须为非负数，最多两位小数' })
  amount?: string;
  @ApiPropertyOptional({ enum: ['CNY', 'USD', 'EUR'] })
  @IsOptional()
  @IsIn(['CNY', 'USD', 'EUR'], { message: '请选择有效的业务状态或选项' })
  currency?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString({ strict: true }, { message: '请输入有效日期' })
  expectedCloseDate?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(191, { message: '输入内容超过允许长度' })
  competitor?: string | null;
  @ApiPropertyOptional({ enum: ['LOW', 'MEDIUM', 'HIGH'] })
  @IsOptional()
  @IsIn(['LOW', 'MEDIUM', 'HIGH'], { message: '请选择有效的业务状态或选项' })
  riskLevel?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(10000, { message: '输入内容超过允许长度' })
  description?: string | null;
}
export class UpdateOpportunityDto extends PartialType(CreateOpportunityDto) {}
export class CreateTaskDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('all', { message: '请选择有效的关联记录' })
  ownerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('all', { message: '请选择有效的关联记录' }) teamId?:
    string | null;
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MinLength(1, { message: '必填信息不能为空' })
  @MaxLength(191, { message: '输入内容超过允许长度' })
  name!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MaxLength(10000, { message: '输入内容超过允许长度' })
  description?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('all', { message: '请选择有效的关联记录' })
  customerId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('all', { message: '请选择有效的关联记录' }) leadId?:
    string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('all', { message: '请选择有效的关联记录' })
  opportunityId?: string | null;
  @ApiProperty() @IsDateString({ strict: true }, { message: '请输入有效日期' }) dueAt!: string;
  @ApiPropertyOptional({ enum: ['LOW', 'MEDIUM', 'HIGH'] })
  @IsOptional()
  @IsIn(['LOW', 'MEDIUM', 'HIGH'], { message: '请选择有效的业务状态或选项' })
  priority?: string;
  @ApiPropertyOptional({ enum: ['TODO', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] })
  @IsOptional()
  @IsIn(['TODO', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'], {
    message: '请选择有效的业务状态或选项',
  })
  status?: string;
}
export class UpdateTaskDto extends PartialType(CreateTaskDto) {}
export class CreateActivityDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('all', { message: '请选择有效的关联记录' })
  ownerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID('all', { message: '请选择有效的关联记录' }) teamId?:
    string | null;
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MinLength(1, { message: '必填信息不能为空' })
  @MaxLength(191, { message: '输入内容超过允许长度' })
  name!: string;
  @ApiPropertyOptional({ enum: ['CALL', 'VISIT', 'MEETING', 'EMAIL', 'OTHER'] })
  @IsOptional()
  @IsIn(['CALL', 'VISIT', 'MEETING', 'EMAIL', 'OTHER'], { message: '请选择有效的业务状态或选项' })
  type?: string;
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效文本' })
  @MinLength(1, { message: '必填信息不能为空' })
  @MaxLength(10000, { message: '输入内容超过允许长度' })
  content!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('all', { message: '请选择有效的关联记录' })
  customerId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID('all', { message: '请选择有效的关联记录' }) leadId?:
    string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('all', { message: '请选择有效的关联记录' })
  opportunityId?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('all', { message: '请选择有效的关联记录' })
  contactId?: string | null;
  @ApiPropertyOptional({ description: '关联的跟进任务，用于记录执行反馈' })
  @IsOptional()
  @IsUUID('all', { message: '请选择有效的关联记录' })
  taskId?: string | null;
  @ApiProperty() @IsDateString({ strict: true }, { message: '请输入有效日期' }) occurredAt!: string;
}
export class UpdateActivityDto extends PartialType(CreateActivityDto) {}
export class ConvertLeadDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('all', { message: '请选择有效的关联记录' })
  customerId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean({ message: '请选择有效的选项' })
  createOpportunity: boolean = true;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString({ message: '请输入有效文本' })
  @MinLength(1, { message: '必填信息不能为空' })
  @MaxLength(191, { message: '输入内容超过允许长度' })
  opportunityName?: string;
}
export class ChangeStageDto {
  @ApiProperty({ enum: ['QUALIFICATION', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'] })
  @IsIn(['QUALIFICATION', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'], {
    message: '请选择有效的业务状态或选项',
  })
  stage!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString({ message: '请输入有效文本' })
  @MaxLength(2000, { message: '输入内容超过允许长度' })
  reason?: string;
}
export class ShareCrmDto {
  @ApiProperty() @IsUUID('all', { message: '请选择有效的关联记录' }) userId!: string;
  @ApiProperty({ enum: ['read', 'update'] })
  @IsIn(['read', 'update'], { message: '请选择有效的业务状态或选项' })
  action!: 'read' | 'update';
  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString({ strict: true }, { message: '请输入有效日期' })
  expiresAt?: string;
}
