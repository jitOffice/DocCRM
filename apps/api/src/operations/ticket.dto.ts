import { ApiProperty, ApiPropertyOptional, PartialType, OmitType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  Equals,
  IsBoolean,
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
} from 'class-validator';
import { PaginationQueryDto } from '../common/dto/pagination.dto';
export const TICKET_STATES = [
  'NEW',
  'ASSIGNED',
  'IN_PROGRESS',
  'WAITING',
  'RESOLVED',
  'CLOSED',
] as const;
export class CreateTicketDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() deliveryId?: string | null;
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(191)
  name!: string;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(10000) description!: string;
  @ApiProperty() @IsUUID() customerId!: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsUUID() contactId?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsUUID() contractId?: string | null;
  @ApiPropertyOptional({ enum: ['LOW', 'MEDIUM', 'HIGH'] })
  @IsOptional()
  @IsIn(['LOW', 'MEDIUM', 'HIGH'])
  priority?: string;
  @ApiProperty() @IsDateString({ strict: true }) responseDueAt!: string;
  @ApiProperty() @IsDateString({ strict: true }) dueAt!: string;
}
export class TicketVersionDto {
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) expectedVersion!: number;
}
export class TicketReasonDto extends TicketVersionDto {
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(2000)
  reason!: string;
}
export class UpdateTicketDto extends PartialType(
  OmitType(CreateTicketDto, ['customerId'] as const),
) {
  @ApiProperty() @IsInt() @Min(1) expectedVersion!: number;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(2000) reason!: string;
}
export class AssignTicketDto extends TicketReasonDto {
  @ApiProperty() @IsUUID() ownerId!: string;
}
export class TicketStateDto extends TicketReasonDto {
  @ApiProperty({ enum: ['IN_PROGRESS', 'WAITING', 'RESOLVED'] })
  @IsIn(['IN_PROGRESS', 'WAITING', 'RESOLVED'])
  status!: string;
}
export class CloseTicketDto extends TicketReasonDto {
  @ApiProperty() @IsBoolean() @Equals(true) confirmed!: boolean;
}
export class TicketFeedbackDto extends TicketVersionDto {
  @ApiProperty() @IsBoolean() @Equals(true) confirmed!: boolean;
  @ApiProperty() @IsInt() @Min(1) @Max(5) rating!: number;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(191) reference!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) comment?: string;
}
export class TicketQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() contractId?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['true']) withoutContract?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(191) q?: string;
  @ApiPropertyOptional({ enum: TICKET_STATES }) @IsOptional() @IsIn(TICKET_STATES) status?: string;
  @ApiPropertyOptional({ enum: ['LOW', 'MEDIUM', 'HIGH'] })
  @IsOptional()
  @IsIn(['LOW', 'MEDIUM', 'HIGH'])
  priority?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() customerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() deliveryId?: string;
  @ApiPropertyOptional({ enum: ['response', 'resolution'] })
  @IsOptional()
  @IsIn(['response', 'resolution'])
  overdue?: 'response' | 'resolution';
}
