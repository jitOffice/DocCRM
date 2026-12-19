import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type, Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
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
  ValidateNested,
} from 'class-validator';
import { CrmListDto } from '../crm/crm.dto';
const decimal = /^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/;
export class QuoteLineDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(191) name!: string;
  @ApiProperty()
  @IsString()
  @Matches(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,3})?$/, { message: '数量最多三位小数' })
  quantity!: string;
  @ApiProperty()
  @IsString()
  @Matches(decimal, { message: '单价须为非负金额，最多两位小数' })
  unitPrice!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(decimal, { message: '请输入有效折扣百分比' })
  discountRate?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(decimal, { message: '请输入有效税率' })
  taxRate?: string;
}
export class CalculateQuoteDto {
  @ApiProperty({ type: [QuoteLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => QuoteLineDto)
  items!: QuoteLineDto[];
}
export class CreateQuoteDto extends CalculateQuoteDto {
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1, { message: '请输入报价名称' })
  @MaxLength(191)
  name!: string;
  @ApiProperty() @IsUUID('all', { message: '请选择有效客户' }) customerId!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() opportunityId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID() ownerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['CNY', 'USD', 'EUR']) currency?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  validUntil?: string | null;
}
export class UpdateQuoteDto extends PartialType(CreateQuoteDto) {
  @ApiProperty() @IsInt() @Min(1) expectedVersion!: number;
}
export class CreateContractDto {
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1, { message: '请输入合同名称' })
  @MaxLength(191)
  name!: string;
  @ApiProperty() @IsUUID() customerId!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() opportunityId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID() quoteId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsUUID() ownerId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(decimal, { message: '合同金额最多两位小数' })
  amount?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['CNY', 'USD', 'EUR']) currency?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  signDate?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  effectiveDate?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  expiryDate?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(191) archiveReference?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(10000) description?: string | null;
}
export class UpdateContractDto extends PartialType(CreateContractDto) {
  @ApiProperty() @IsInt() @Min(1) expectedVersion!: number;
}
export class CreatePaymentPlanDto {
  @ApiProperty() @IsUUID() contractId!: string;
  @ApiProperty()
  @IsString()
  @MinLength(1, { message: '请输入付款计划名称' })
  @MaxLength(191)
  name!: string;
  @ApiProperty() @IsString() @Matches(decimal, { message: '应收金额最多两位小数' }) amount!: string;
  @ApiProperty() @IsDateString({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) dueDate!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() ownerId?: string;
}
export class UpdatePaymentPlanDto extends PartialType(CreatePaymentPlanDto) {
  @ApiProperty() @IsInt() @Min(1) expectedVersion!: number;
}
export class CreateReceiptDto {
  @ApiProperty() @IsUUID() planId!: string;
  @ApiProperty() @IsString() @Matches(decimal, { message: '实收金额最多两位小数' }) amount!: string;
  @ApiProperty() @IsDateString({ strict: true }) receivedAt!: string;
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1, { message: '请输入回款凭证编号' })
  @MaxLength(100)
  reference!: string;
  @ApiProperty() @IsUUID() idempotencyKey!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) note?: string | null;
}
export class FinanceStatusDto {
  @ApiProperty()
  @IsIn(['SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'SIGNED', 'COMPLETED', 'VOID'])
  status!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(2) @MaxLength(500) reason?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() signedConfirmed?: boolean;
}
export class FinancialReasonDto {
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2, { message: '请填写操作原因' })
  @MaxLength(500)
  reason!: string;
}
export class FinanceListDto extends CrmListDto {
  @ApiPropertyOptional() @IsOptional() @IsIn(['true']) signedOnly?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['true']) availableOutcome?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() excludeId?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['VOID']) excludeStatus?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() contractId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() quoteId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() planId?: string;
}
