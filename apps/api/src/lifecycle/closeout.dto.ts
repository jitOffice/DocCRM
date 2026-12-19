import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsOptional,
  IsDateString,
  IsUUID,
  IsIn,
  Matches,
  IsString,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from '../common/dto/pagination.dto';
export const OVERVIEW_KINDS = [
  'customer',
  'lead',
  'opportunity',
  'quote',
  'contract',
  'receipt',
  'payment',
  'delivery',
  'ticket',
  'success',
] as const;
export type OverviewKind = (typeof OVERVIEW_KINDS)[number];
export class OverviewQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  start?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  end?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() departmentId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() ownerId?: string;
  @ApiPropertyOptional({ enum: OVERVIEW_KINDS })
  @IsOptional()
  @IsIn(OVERVIEW_KINDS)
  businessType?: OverviewKind;
  @ApiPropertyOptional() @IsOptional() @IsUUID() customerId?: string;
}

export class LifecycleQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional({ enum: ['latest', 'earliest'], default: 'latest' })
  @IsOptional()
  @IsIn(['latest', 'earliest'], { message: '请选择有效的事件排序方式' })
  sort: 'latest' | 'earliest' = 'latest';
}
