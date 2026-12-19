import { ApiProperty, ApiPropertyOptional, PartialType, OmitType } from '@nestjs/swagger';
import {
  Equals,
  IsBoolean,
  IsDateString,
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
import { PaginationQueryDto } from '../common/dto/pagination.dto';
export const SUCCESS_PERMISSIONS = {
  'ops:success:read': '查看客户成功与续约',
  'ops:success:create': '创建客户成功计划',
  'ops:success:update': '更新跟进与人工健康评估',
  'ops:success:execute': '确认客户成功业务联动',
};
export const SUCCESS_ROLES = ['SALES', 'SALES_MANAGER', 'CUSTOMER_SUCCESS'];
export class CreateSuccessPlanDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() ticketId?: string | null;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(191) name!: string;
  @ApiProperty() @IsUUID() customerId!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() contractId?: string | null;
  @ApiProperty({ enum: ['RENEWAL', 'UPSELL', 'RETENTION'] })
  @IsIn(['RENEWAL', 'UPSELL', 'RETENTION'])
  kind!: string;
  @ApiProperty({ enum: ['HEALTHY', 'WATCH', 'AT_RISK'] })
  @IsIn(['HEALTHY', 'WATCH', 'AT_RISK'])
  health!: string;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(5000) assessment!: string;
  @ApiProperty()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  targetDate!: string;
  @ApiProperty() @IsDateString({ strict: true }) nextFollowUpAt!: string;
  @ApiProperty()
  @IsString()
  @Matches(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/)
  expectedAmount!: string;
  @ApiProperty({ enum: ['CNY', 'USD', 'EUR'] }) @IsIn(['CNY', 'USD', 'EUR']) currency!: string;
}
export class UpdateSuccessPlanDto extends PartialType(
  OmitType(CreateSuccessPlanDto, ['customerId'] as const),
) {
  @ApiProperty() @IsInt() @Min(1) expectedVersion!: number;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(2000) reason!: string;
}
export class RepairSuccessLinksDto {
  @ApiProperty() @IsInt() @Min(1) expectedVersion!: number;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(2000) reason!: string;
}
export class ExecuteSuccessDto {
  @ApiProperty() @IsInt() @Min(1) expectedVersion!: number;
  @ApiProperty() @IsBoolean() @Equals(true) confirmed!: boolean;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(2000) reason!: string;
}
export class SuccessStateDto extends ExecuteSuccessDto {
  @ApiProperty({ enum: ['IN_PROGRESS', 'AT_RISK', 'WON', 'LOST', 'CANCELLED'] })
  @IsIn(['IN_PROGRESS', 'AT_RISK', 'WON', 'LOST', 'CANCELLED'])
  status!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() outcomeContractId?: string;
}
export class SuccessQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(191) q?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['PLANNED', 'IN_PROGRESS', 'AT_RISK', 'WON', 'LOST', 'CANCELLED'])
  status?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() customerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() ticketId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() contractId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() opportunityId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() taskId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() outcomeContractId?: string;
}
