import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { CrmListDto } from './crm.dto';
export class LifecycleQueryDto extends CrmListDto {
  @ApiProperty({ enum: ['customer', 'lead'] }) @IsIn(['customer', 'lead']) kind!:
    'customer' | 'lead';
}
export class DuplicateQueryDto extends LifecycleQueryDto {
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(191) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(191) email?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(32) phone?: string;
}
export class PoolActionDto {
  @ApiProperty() @IsDateString({ strict: true }) expectedUpdatedAt!: string;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(500) reason!: string;
}
