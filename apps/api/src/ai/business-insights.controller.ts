import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@doccrm/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../rbac/permission.decorator';
import {
  ANALYSIS_TYPES,
  type AnalysisType,
  BusinessInsightsService,
} from './business-insights.service';
class BusinessAnalysisQueryDto {
  @ApiProperty({ enum: ANALYSIS_TYPES }) @IsIn(ANALYSIS_TYPES) kind!: AnalysisType;
  @ApiPropertyOptional({ maxLength: 100 }) @IsOptional() @IsString() @MaxLength(100) q?: string;
}
@Controller('ai/business')
@ApiBearerAuth()
@ApiTags('business intelligence')
@RequirePermissions('ai:workspace:use')
export class BusinessInsightsController {
  constructor(private readonly service: BusinessInsightsService) {}
  @Get('options') options(@Query() query: BusinessAnalysisQueryDto, @CurrentUser() user: AuthUser) {
    return this.service.options(query.kind, query.q, user.id);
  }
  @Get(':id') snapshot(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: BusinessAnalysisQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.snapshot(query.kind, id, user.id);
  }
}
