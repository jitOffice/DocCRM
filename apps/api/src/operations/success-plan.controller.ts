import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@doccrm/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../rbac/permission.decorator';
import { SuccessPlanService } from './success-plan.service';
import {
  RepairSuccessLinksDto,
  CreateSuccessPlanDto,
  ExecuteSuccessDto,
  SuccessQueryDto,
  SuccessStateDto,
  UpdateSuccessPlanDto,
} from './success-plan.dto';
@Controller('customer-success/plans')
@ApiBearerAuth()
@ApiTags('customer success')
@RequirePermissions('ops:success:read')
export class SuccessPlanController {
  constructor(private readonly service: SuccessPlanService) {}
  @Get() list(@Query() q: SuccessQueryDto, @CurrentUser() u: AuthUser) {
    return this.service.list(q, u.id);
  }
  @Get('stats') stats(@CurrentUser() u: AuthUser) {
    return this.service.stats(u.id);
  }
  @Post() @RequirePermissions('ops:success:create') create(
    @Body() dto: CreateSuccessPlanDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.create(dto, u.id);
  }
  @Get(':id') get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.service.get(id, u.id);
  }
  @Patch(':id') @RequirePermissions('ops:success:update') update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSuccessPlanDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.update(id, dto, u.id);
  }
  @Post(':id/state') @RequirePermissions('ops:success:update') state(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SuccessStateDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.state(id, dto, u.id);
  }
  @Post(':id/task') @RequirePermissions('ops:success:execute') task(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ExecuteSuccessDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.execute(id, dto, u.id, 'task');
  }
  @Post(':id/opportunity') @RequirePermissions('ops:success:execute') opportunity(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ExecuteSuccessDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.execute(id, dto, u.id, 'opportunity');
  }
  @Get(':id/link-issues') issues(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.linkIssues(id, u.id);
  }
  @Post(':id/repair-links') @RequirePermissions('ops:success:update') repair(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RepairSuccessLinksDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.repairLinks(id, dto, u.id);
  }
  @Get(':id/history') history(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.service.history(id, u.id);
  }
}
