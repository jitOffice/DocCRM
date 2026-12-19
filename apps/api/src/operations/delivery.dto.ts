import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '../common/dto/pagination.dto';
export class CreateDeliveryDto {
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(191) name!: string;
  @ApiProperty() @IsUUID() contractId!: string;
  @ApiProperty() @IsDateString({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) startDate!: string;
  @ApiProperty() @IsDateString({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) dueDate!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() ownerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(10000) description?: string;
}
export class ReassignDeliveryDto {
  @ApiProperty() @IsInt() @Min(1) expectedVersion!: number;
  @ApiProperty() @IsUUID() ownerId!: string;
  @ApiProperty() @IsUUID() departmentId!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() teamId?: string;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(2000) reason!: string;
}
export class DeliveryStateDto {
  @ApiProperty() @IsInt() @Min(1) expectedVersion!: number;
  @ApiProperty() @IsIn(['ACTIVE', 'BLOCKED', 'ACCEPTED', 'CANCELLED']) status!: string;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(2000) reason!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(191)
  acceptanceReference?: string;
}
export class DeliveryQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() contractId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() customerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['PLANNED', 'ACTIVE', 'BLOCKED', 'ACCEPTED', 'CANCELLED'])
  status?: string;
}
export class DeliveryAssigneesDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() departmentId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() teamId?: string;
}
export class CreateMilestoneDto {
  @ApiProperty() @IsInt() @Min(1) expectedProjectVersion!: number;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(191) name!: string;
  @ApiProperty() @IsDateString({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) dueDate!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() ownerId?: string;
}
export class MilestoneStateDto {
  @ApiProperty() @IsInt() @Min(1) expectedVersion!: number;
  @ApiProperty()
  @IsIn(['IN_PROGRESS', 'SUBMITTED', 'ACCEPTED', 'BLOCKED', 'CANCELLED'])
  status!: string;
  @ApiProperty() @IsInt() @Min(0) @Max(100) progress!: number;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(2000) reason!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(191)
  acceptanceReference?: string;
}
