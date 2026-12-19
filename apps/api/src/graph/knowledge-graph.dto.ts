import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { GRAPH_SOURCES, type GraphKind } from './graph-ontology';
export class GraphQueryDto {
  @ApiProperty({ enum: Object.keys(GRAPH_SOURCES) })
  @IsIn(Object.keys(GRAPH_SOURCES))
  kind!: GraphKind;
  @ApiProperty({ format: 'uuid' }) @IsUUID() id!: string;
  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: 3 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3)
  depth = 1;
  @ApiPropertyOptional({ default: 80, minimum: 10, maximum: 150 })
  @Type(() => Number)
  @IsInt()
  @Min(10)
  @Max(150)
  limit = 80;
  @ApiPropertyOptional({ maxLength: 80, description: '目标节点 kind:UUID，用于有界路径查询' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  target?: string;
}
export class GraphSearchDto {
  @ApiPropertyOptional({
    default: 'customer',
    enum: [
      'customer',
      'contact',
      'lead',
      'opportunity',
      'task',
      'activity',
      'quote',
      'contract',
      'payment',
      'document',
      'delivery',
      'ticket',
      'success',
    ],
  })
  @IsIn([
    'customer',
    'contact',
    'lead',
    'opportunity',
    'task',
    'activity',
    'quote',
    'contract',
    'payment',
    'document',
    'delivery',
    'ticket',
    'success',
  ])
  kind: GraphKind = 'customer';
  @ApiPropertyOptional({ maxLength: 100 }) @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional({ default: 1 }) @Type(() => Number) @IsInt() @Min(1) @Max(10000) page = 1;
}
