import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@doccrm/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../rbac/permission.decorator';
import { ApprovalsService } from './approvals.service';
import {
  ApprovalDecisionDto,
  ApprovalListDto,
  ApprovalReasonDto,
  SaveTemplateDto,
  SubmitApprovalDto,
} from './approval.dto';
@ApiTags('approvals')
@ApiBearerAuth()
@Controller('approvals')
export class ApprovalsController {
  constructor(private readonly s: ApprovalsService) {}
  @Get('templates') @RequirePermissions('approval:template:read') templates(
    @CurrentUser() u: AuthUser,
    @Query() q: ApprovalListDto,
  ) {
    return this.s.templates(u.id, q);
  }
  @Get('available-templates') @RequirePermissions('approval:submit') available(
    @CurrentUser() u: AuthUser,
    @Query() q: ApprovalListDto,
  ) {
    return this.s.templates(u.id, q, true);
  }
  @Get('template-choices') @RequirePermissions('approval:template:read') choices(
    @CurrentUser() u: AuthUser,
  ) {
    return this.s.choices(u.id);
  }
  @Get('templates/:id') @RequirePermissions('approval:template:read') template(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.s.getTemplate(id, u.id);
  }
  @Post('templates') @RequirePermissions('approval:template:create') create(
    @CurrentUser() u: AuthUser,
    @Body() dto: SaveTemplateDto,
  ) {
    return this.s.saveTemplate(u.id, dto);
  }
  @Patch('templates/:id') @RequirePermissions('approval:template:update') edit(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveTemplateDto,
  ) {
    return this.s.saveTemplate(u.id, dto, id);
  }
  @Post('templates/:id/publish') @RequirePermissions('approval:template:publish') publish(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.s.templateStatus(id, u.id, true);
  }
  @Post('templates/:id/disable') @RequirePermissions('approval:template:disable') disable(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.s.templateStatus(id, u.id, false);
  }
  @Get('inbox') @RequirePermissions('approval:inbox:read') inbox(
    @CurrentUser() u: AuthUser,
    @Query() q: ApprovalListDto,
  ) {
    return this.s.list(u.id, 'inbox', q);
  }
  @Get('initiated') @RequirePermissions('approval:initiated:read') initiated(
    @CurrentUser() u: AuthUser,
    @Query() q: ApprovalListDto,
  ) {
    return this.s.list(u.id, 'initiated', q);
  }
  @Get('processed') @RequirePermissions('approval:processed:read') processed(
    @CurrentUser() u: AuthUser,
    @Query() q: ApprovalListDto,
  ) {
    return this.s.list(u.id, 'processed', q);
  }
  @Post('submit') @RequirePermissions('approval:submit') submit(
    @CurrentUser() u: AuthUser,
    @Body() dto: SubmitApprovalDto,
  ) {
    return this.s.submit(u.id, dto);
  }
  @Get(':id') @RequirePermissions('approval:detail:read') detail(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.s.detail(id, u.id);
  }
  @Post(':id/approve') @RequirePermissions('approval:approve') approve(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApprovalDecisionDto,
  ) {
    return this.s.decide(id, u.id, dto, true);
  }
  @Post(':id/reject') @RequirePermissions('approval:reject') reject(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApprovalDecisionDto,
  ) {
    return this.s.decide(id, u.id, dto, false);
  }
  @Post(':id/withdraw') @RequirePermissions('approval:withdraw') withdraw(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApprovalReasonDto,
  ) {
    return this.s.withdraw(id, u.id, dto.opinion);
  }
}
