import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { PaginatedData, PaginationQuery } from '@doccrm/shared';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '@doccrm/shared';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class PaginationQueryDto implements PaginationQuery {
  @ApiPropertyOptional({
    description: '页码，从 1 开始',
    default: 1,
    minimum: 1,
    example: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'page 必须是整数' })
  @Min(1, { message: 'page 最小为 1' })
  page: number = 1;

  @ApiPropertyOptional({
    description: `每页数量，最大 ${MAX_PAGE_SIZE}`,
    default: DEFAULT_PAGE_SIZE,
    minimum: 1,
    maximum: MAX_PAGE_SIZE,
    example: DEFAULT_PAGE_SIZE,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'pageSize 必须是整数' })
  @Min(1, { message: 'pageSize 最小为 1' })
  @Max(MAX_PAGE_SIZE, { message: `pageSize 不能超过 ${MAX_PAGE_SIZE}` })
  pageSize: number = DEFAULT_PAGE_SIZE;
}

export class PageMetaDto {
  @ApiProperty({ description: '当前页码', example: 1 })
  page!: number;

  @ApiProperty({ description: '每页数量', example: DEFAULT_PAGE_SIZE })
  pageSize!: number;

  @ApiProperty({ description: '记录总数', example: 128 })
  total!: number;

  @ApiProperty({ description: '总页数', example: 7 })
  totalPages!: number;
}

export class PaginatedResponseDto<T> implements PaginatedData<T> {
  @ApiProperty({ description: '当前页数据', isArray: true })
  items!: T[];

  @ApiProperty({ description: '当前页码', example: 1 })
  page!: number;

  @ApiProperty({ description: '每页数量', example: DEFAULT_PAGE_SIZE })
  pageSize!: number;

  @ApiProperty({ description: '记录总数', example: 128 })
  total!: number;

  @ApiProperty({ description: '总页数', example: 7 })
  totalPages!: number;
}
