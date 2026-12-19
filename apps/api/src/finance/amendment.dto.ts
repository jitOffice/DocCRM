import { ApiProperty } from '@nestjs/swagger';
import { OmitType, PartialType } from '@nestjs/swagger';
import { Type, Transform } from 'class-transformer';
import {
  IsInt,
  Min,
  IsString,
  MinLength,
  MaxLength,
  ValidateNested,
  IsDefined,
  IsUUID,
} from 'class-validator';
import { CreateContractDto } from './finance.dto';
export class AmendmentProposalDto extends PartialType(
  OmitType(CreateContractDto, [
    'customerId',
    'opportunityId',
    'quoteId',
    'ownerId',
    'currency',
  ] as const),
) {}
export class SaveAmendmentDto {
  @ApiProperty() @IsInt() @Min(1) expectedVersion!: number;
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(2000)
  reason!: string;
  @ApiProperty({ type: AmendmentProposalDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => AmendmentProposalDto)
  proposed!: AmendmentProposalDto;
}
export class ApplyAmendmentDto {
  @ApiProperty() @IsInt() @Min(1) expectedVersion!: number;
}
export class AmendmentIdDto {
  @ApiProperty() @IsUUID() contractId!: string;
}
