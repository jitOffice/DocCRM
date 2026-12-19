import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@doccrm/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../rbac/permission.decorator';
import { CrmService } from './crm.service';
import { DuplicateQueryDto, LifecycleQueryDto, PoolActionDto } from './lifecycle.dto';
@Controller('crm/lifecycle')
@ApiBearerAuth()
@ApiTags('CRM lifecycle')
export class LifecycleController {
  constructor(private readonly crm: CrmService) {}
  @Get('duplicates') duplicates(@Query() q: DuplicateQueryDto, @CurrentUser() u: AuthUser) {
    return this.crm.duplicates(q, u.id);
  }
  @Get('pool') pool(@Query() q: LifecycleQueryDto, @CurrentUser() u: AuthUser) {
    return this.crm.poolList(q, u.id);
  }
  @Post('customers/:id/release') @RequirePermissions('crm:customer:pool:release') releaseCustomer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PoolActionDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.crm.releaseToPool('customer', id, dto, u.id);
  }
  @Post('customers/:id/claim') @RequirePermissions('crm:customer:pool:claim') claimCustomer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PoolActionDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.crm.claimFromPool('customer', id, dto, u.id);
  }
  @Post('leads/:id/release') @RequirePermissions('crm:lead:pool:release') releaseLead(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PoolActionDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.crm.releaseToPool('lead', id, dto, u.id);
  }
  @Post('leads/:id/claim') @RequirePermissions('crm:lead:pool:claim') claimLead(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PoolActionDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.crm.claimFromPool('lead', id, dto, u.id);
  }
}
