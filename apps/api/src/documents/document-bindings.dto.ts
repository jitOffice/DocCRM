import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

export const DOCUMENT_BUSINESS_TYPES = [
  'lead',
  'customer',
  'opportunity',
  'contract',
  'ticket',
  'delivery',
  'success',
] as const;
export const DOCUMENT_CATEGORIES = [
  'LEAD_INTERVIEW',
  'CUSTOMER_INTERVIEW',
  'DUE_DILIGENCE',
  'OPPORTUNITY_PROPOSAL',
  'TECHNICAL_SOLUTION',
  'MEETING_NOTES',
  'RISK_ASSESSMENT',
  'CONTRACT_DRAFT',
  'CONTRACT_AMENDMENT',
  'OTHER',
] as const;

export type DocumentBusinessType = (typeof DOCUMENT_BUSINESS_TYPES)[number];
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export class DocumentBindingQueryDto {
  @ApiProperty({ enum: DOCUMENT_BUSINESS_TYPES })
  @IsIn(DOCUMENT_BUSINESS_TYPES, { message: '请选择有效的业务类型' })
  businessType!: DocumentBusinessType;

  @ApiProperty()
  @IsUUID('all', { message: '请选择有效的业务记录' })
  businessId!: string;
}

export class CreateDocumentBindingDto extends DocumentBindingQueryDto {
  @ApiProperty({ description: 'JitWord 中已经存在的文档 ID' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效的文档 ID' })
  @MinLength(1, { message: '文档 ID 不能为空' })
  @MaxLength(191, { message: '文档 ID 过长' })
  docId!: string;

  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效的文档名称' })
  @MinLength(1, { message: '文档名称不能为空' })
  @MaxLength(191, { message: '文档名称过长' })
  name!: string;

  @ApiProperty({ enum: DOCUMENT_CATEGORIES })
  @IsIn(DOCUMENT_CATEGORIES, { message: '请选择有效的文档类型' })
  category!: DocumentCategory;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效的说明' })
  @MaxLength(500, { message: '说明不能超过 500 个字符' })
  description?: string | null;
}

export class CreateRemoteDocumentDto extends OmitType(CreateDocumentBindingDto, [
  'docId',
] as const) {}

export class CreateLocalDocumentBindingDto {
  @ApiProperty({ format: 'uuid', description: '已上传的本地附件版本 ID' })
  @IsUUID('all', { message: '请选择有效的本地附件' })
  localDocumentId!: string;

  @ApiProperty({ enum: ['NEW'], description: '每个附件版本使用独立的在线文档' })
  @IsIn(['NEW'], { message: '新附件版本必须创建独立在线文档，请刷新后重新初始化。' })
  mode!: 'NEW' | 'REIMPORT_PREVIOUS';
}

export class UpdateDocumentBindingDto {
  @ApiProperty({ description: '读取记录时返回的 updatedAt，用于并发保护' })
  @IsDateString({ strict: true }, { message: '文档关联记录已变化，请刷新后重试' })
  expectedUpdatedAt!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效的文档名称' })
  @MinLength(1, { message: '文档名称不能为空' })
  @MaxLength(191, { message: '文档名称过长' })
  name?: string;

  @ApiPropertyOptional({ enum: DOCUMENT_CATEGORIES })
  @IsOptional()
  @IsIn(DOCUMENT_CATEGORIES, { message: '请选择有效的文档类型' })
  category?: DocumentCategory;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: '请输入有效的说明' })
  @MaxLength(500, { message: '说明不能超过 500 个字符' })
  description?: string | null;
}

export class DocumentSessionDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('all', { message: '在线文档初始化凭证无效，请重新初始化' })
  importAttemptId?: string;
}

export class DocumentImportAttemptDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('all', { message: '在线文档初始化凭证无效，请重新初始化' })
  importAttemptId!: string;
}
