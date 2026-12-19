import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@doccrm/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../rbac/permission.decorator';
import { DeliveryService } from './delivery.service';
import {
  DeliveryAssigneesDto,
  ReassignDeliveryDto,
  CreateDeliveryDto,
  CreateMilestoneDto,
  DeliveryQueryDto,
  DeliveryStateDto,
  MilestoneStateDto,
} from './delivery.dto';
@Controller('delivery/projects')
@ApiBearerAuth()
@ApiTags('delivery')
export class DeliveryController {
  constructor(private readonly service: DeliveryService) {}
  @Get() @RequirePermissions('ops:delivery:read') list(
    @Query() q: DeliveryQueryDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.list(q, u.id);
  }
  @Post() @RequirePermissions('ops:delivery:create') create(
    @Body() dto: CreateDeliveryDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.create(dto, u.id);
  }
  @Get(':id') @RequirePermissions('ops:delivery:read') get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.get(id, u.id);
  }
  @Post(':id/state') @RequirePermissions('ops:delivery:update') state(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DeliveryStateDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.changeState(id, dto, u.id);
  }
  @Get(':id/milestones') @RequirePermissions('ops:delivery:read') milestones(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.milestones(id, u.id);
  }
  @Post(':id/milestones') @RequirePermissions('ops:delivery:update') createMilestone(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateMilestoneDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.addMilestone(id, dto, u.id);
  }
  @Post(':id/milestones/:milestoneId/state') @RequirePermissions('ops:delivery:update') milestone(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('milestoneId', ParseUUIDPipe) milestoneId: string,
    @Body() dto: MilestoneStateDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.changeMilestone(id, milestoneId, dto, u.id);
  }
  @Get(':id/assignees') @RequirePermissions('ops:delivery:reassign') assignees(
    @Query() dto: DeliveryAssigneesDto,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.assignees(id, u.id, dto);
  }
  @Post(':id/reassign') @RequirePermissions('ops:delivery:reassign') reassign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReassignDeliveryDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.reassign(id, dto, u.id);
  }
  @Get(':id/handovers') @RequirePermissions('ops:delivery:read') handovers(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.handovers(id, u.id);
  }
  @Get(':id/history') @RequirePermissions('ops:delivery:read') history(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.history(id, u.id);
  }
}
