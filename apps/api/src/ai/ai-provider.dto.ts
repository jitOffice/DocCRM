import { Type, Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class SaveAiProviderDto {
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;
  @ApiProperty() @IsString() @MaxLength(500) baseUrl!: string;
  @ApiProperty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(191)
  model!: string;
  @ApiPropertyOptional({ writeOnly: true })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  apiKey?: string;
  @ApiPropertyOptional() @IsBoolean() clearKey = false;
  @ApiPropertyOptional() @IsBoolean() enabled = true;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsNumber() @Min(0) @Max(2) temperature:
    number | null = 0.2;
  @ApiPropertyOptional() @IsInt() @Min(16) @Max(8192) maxTokens = 2048;
  @ApiPropertyOptional({ enum: ['max_tokens', 'max_completion_tokens'] })
  @IsIn(['max_tokens', 'max_completion_tokens'])
  tokenParameter: 'max_tokens' | 'max_completion_tokens' = 'max_tokens';
  @ApiPropertyOptional() @IsBoolean() includeUsage = true;
  @ApiPropertyOptional() @IsInt() @Min(1000) @Max(120000) timeoutMs = 60000;
  @ApiPropertyOptional() @IsInt() @Min(0) @Max(2) retries = 1;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) expectedVersion?: number;
}
export class AiLogQueryDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(50) pageSize = 20;
}


export class SavePersonalAiProviderDto {
  @ApiProperty({ description: '模型名称' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(191)
  model!: string;

  @ApiPropertyOptional({ writeOnly: true })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(4096)
  apiKey?: string;

  @ApiPropertyOptional({ minimum: 0, maximum: 2, default: 0.7 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(2)
  temperature?: number;

  @ApiProperty({ description: '明确确认将请求发送至所选第三方 AI 服务商' })
  @IsBoolean()
  consentAccepted!: boolean;
}
