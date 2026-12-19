import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  Equals,
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { DOCUMENT_CATEGORIES } from '../documents/document-bindings.dto';
import {
  LOCAL_DOCUMENT_BUSINESS_TYPES as DOCUMENT_BUSINESS_TYPES,
  type LocalDocumentBusinessType as DocumentBusinessType,
} from '../documents/local-document.types';
import { ANALYSIS_TYPES, type AnalysisType } from './business-insights.service';
export class AiSearchFiltersDto {
  @ApiPropertyOptional({ enum: ANALYSIS_TYPES })
  @IsOptional()
  @IsIn(ANALYSIS_TYPES)
  analysisType?: AnalysisType;
  @ApiPropertyOptional() @IsOptional() @IsUUID() analysisId?: string;
  @ApiPropertyOptional({ enum: DOCUMENT_BUSINESS_TYPES })
  @IsOptional()
  @IsIn(DOCUMENT_BUSINESS_TYPES)
  businessType?: DocumentBusinessType;
  @ApiPropertyOptional() @IsOptional() @IsUUID() businessId?: string;
  @ApiPropertyOptional({ enum: DOCUMENT_CATEGORIES })
  @IsOptional()
  @IsIn(DOCUMENT_CATEGORIES)
  category?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(2) @MaxLength(200) keywords?: string;
}
export class AskAiDto {
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(2000)
  question!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() conversationId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @ValidateNested()
  @Type(() => AiSearchFiltersDto)
  filters?: AiSearchFiltersDto;
}
export class CreateAiTaskDraftDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(191) name!: string;
  @ApiProperty() @IsDateString({ strict: true }) dueAt!: string;
  @ApiPropertyOptional() @IsIn(['LOW', 'MEDIUM', 'HIGH']) priority = 'MEDIUM';
  @ApiPropertyOptional() @IsOptional() @IsUUID() customerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) description?: string;
}
export class CreateAiTaskDto extends CreateAiTaskDraftDto {
  @ApiProperty({ description: '同一保存请求的幂等标识，重试时必须保持不变' })
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{8,64}$/)
  requestKey!: string;
  @ApiPropertyOptional({ description: '服务端生成的任务建议标识，未采用 AI 建议时留空' })
  @IsOptional()
  @IsUUID()
  suggestionId?: string;
}
export class ConfirmAiDraftDto {
  @ApiProperty() @IsBoolean() @Equals(true) confirmed!: boolean;
  @ApiProperty() @IsDateString({ strict: true }) expectedUpdatedAt!: string;
}
