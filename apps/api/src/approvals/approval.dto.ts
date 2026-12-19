import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../common/dto/pagination.dto';
import type { BusinessType, NodeConfig } from './approval.entities';
export class ApprovalNodeDto implements NodeConfig {
  @ApiProperty() @IsString() @MaxLength(100) name!: string;
  @ApiProperty({ enum: ['USER', 'ROLE'] }) @IsIn(['USER', 'ROLE']) approverType!: 'USER' | 'ROLE';
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  approverIds!: string[];
  @ApiProperty({ enum: ['ANY', 'ALL'] }) @IsIn(['ANY', 'ALL']) rule!: 'ANY' | 'ALL';
}
export class SaveTemplateDto {
  @ApiProperty() @IsString() @MaxLength(191) name!: string;
  @ApiProperty({ enum: ['quote', 'contract', 'contract_amendment'] })
  @IsIn(['quote', 'contract', 'contract_amendment'])
  businessType!: BusinessType;
  @ApiProperty() @IsString() @MaxLength(2000) description!: string;
  @ApiProperty({ type: [ApprovalNodeDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ApprovalNodeDto)
  nodes!: ApprovalNodeDto[];
  @ApiPropertyOptional() @IsOptional() @IsString() expectedUpdatedAt?: string;
}
export class SubmitApprovalDto {
  @ApiProperty() @IsUUID('4') templateId!: string;
  @ApiProperty({ enum: ['quote', 'contract', 'contract_amendment'] })
  @IsIn(['quote', 'contract', 'contract_amendment'])
  businessType!: BusinessType;
  @ApiProperty() @IsUUID('4') businessId!: string;
  @ApiProperty() @IsInt() @Min(1) expectedVersion!: number;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') previousInstanceId?: string;
}
export class ApprovalDecisionDto {
  @ApiProperty() @IsUUID('4') taskId!: string;
  @ApiProperty() @IsString() @MaxLength(2000) opinion!: string;
}
export class ApprovalReasonDto {
  @ApiProperty() @IsString() @MaxLength(2000) opinion!: string;
}
export class ApprovalListDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['quote', 'contract', 'contract_amendment'])
  businessType?: BusinessType;
  @ApiPropertyOptional() @IsOptional() @IsUUID('4') businessId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'CANCELLED'])
  status?: string;
}
