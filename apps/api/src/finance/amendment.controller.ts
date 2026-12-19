import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@doccrm/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../rbac/permission.decorator';
import { ContractAmendmentsService } from './amendment.service';
import { SaveAmendmentDto, ApplyAmendmentDto } from './amendment.dto';
import { FinanceListDto } from './finance.dto';
@Controller('contracts')
@ApiBearerAuth()
@ApiTags('contract-amendments')
export class ContractAmendmentsController {
  constructor(private readonly s: ContractAmendmentsService) {}
  @Get(':id/amendments') @RequirePermissions('crm:contract:read') list(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: FinanceListDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.s.list(id, u.id, q);
  }
  @Post(':id/amendments') @RequirePermissions('crm:contract:amend') create(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveAmendmentDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.s.save(id, dto, u.id);
  }
  @Patch(':id/amendments/:amendmentId') @RequirePermissions('crm:contract:amend') update(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('amendmentId', ParseUUIDPipe) aid: string,
    @Body() dto: SaveAmendmentDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.s.save(id, dto, u.id, aid);
  }
  @Post('amendments/:id/apply') @RequirePermissions('crm:contract:apply-amendment') apply(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApplyAmendmentDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.s.apply(id, dto.expectedVersion, u.id);
  }
}
