import { Transform, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { DOCUMENT_CATEGORIES } from './document-bindings.dto';
import {
  LOCAL_DOCUMENT_BUSINESS_TYPES,
  type LocalDocumentBusinessType,
} from './local-document.types';

export class UploadLocalDocumentDto {
  @ApiProperty({ enum: LOCAL_DOCUMENT_BUSINESS_TYPES })
  @IsIn(LOCAL_DOCUMENT_BUSINESS_TYPES)
  businessType!: LocalDocumentBusinessType;
  @ApiProperty() @IsUUID() businessId!: string;
  @ApiProperty({ maxLength: 191 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(191)
  name!: string;
  @ApiProperty({ enum: DOCUMENT_CATEGORIES }) @IsIn(DOCUMENT_CATEGORIES) category!: string;
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() previousVersionId?: string;
}

export class LocalDocumentQueryDto {
  @ApiPropertyOptional({ enum: LOCAL_DOCUMENT_BUSINESS_TYPES })
  @IsOptional()
  @IsIn(LOCAL_DOCUMENT_BUSINESS_TYPES)
  businessType?: LocalDocumentBusinessType;
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() businessId?: string;
  @ApiPropertyOptional({ enum: DOCUMENT_CATEGORIES })
  @IsOptional()
  @IsIn(DOCUMENT_CATEGORIES)
  category?: string;
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsUUID() documentId?: string;
  @ApiPropertyOptional({ enum: ['PENDING', 'PROCESSING', 'READY', 'FAILED'] })
  @IsOptional()
  @IsIn(['PENDING', 'PROCESSING', 'READY', 'FAILED'])
  status?: string;
  @ApiPropertyOptional({ maxLength: 200 }) @IsOptional() @IsString() @MaxLength(200) q?: string;
  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: 100000 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page = 1;
  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 50 })
  @Type(() => Number)
  @IsInt({ message: '\u6bcf\u9875\u6570\u91cf\u5fc5\u987b\u662f\u6574\u6570' })
  @Min(1, { message: '\u6bcf\u9875\u81f3\u5c11\u67e5\u8be2 1 \u4efd\u6587\u6863' })
  @Max(50, { message: '\u6bcf\u9875\u6700\u591a\u67e5\u8be2 50 \u4efd\u6587\u6863' })
  pageSize = 20;
}

export class UpdateLocalDocumentDto {
  @ApiProperty({ format: 'date-time' })
  @IsDateString({ strict: true })
  expectedUpdatedAt!: string;
  @ValidateIf((_object, value) => value !== undefined)
  @ApiPropertyOptional({ maxLength: 191 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(191)
  name?: string;
  @ApiPropertyOptional({ enum: DOCUMENT_CATEGORIES })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(DOCUMENT_CATEGORIES)
  category?: string;
}
