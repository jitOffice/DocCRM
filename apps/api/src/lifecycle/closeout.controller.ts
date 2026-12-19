import { LifecycleQueryDto } from './closeout.dto';
import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@doccrm/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../rbac/permission.decorator';
import { CloseoutService } from './closeout.service';
import { OverviewQueryDto } from './closeout.dto';
@Controller('business-overview')
@ApiBearerAuth()
@ApiTags('business-overview')
export class CloseoutController {
  constructor(private readonly s: CloseoutService) {}
  @Get() @RequirePermissions('bi:overview:read') overview(
    @Query() q: OverviewQueryDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.s.overview(q, u.id);
  }
  @Get('choices') @RequirePermissions('bi:overview:read') choices(@CurrentUser() u: AuthUser) {
    return this.s.choices(u.id);
  }
  @Get('records/:kind') @RequirePermissions('bi:overview:read') records(
    @Param('kind') kind: string,
    @Query() q: OverviewQueryDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.s.records(kind, q, u.id);
  }
  @Get('customers/:id/records/:kind') @RequirePermissions('crm:customer:read') customerRecords(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('kind') kind: string,
    @Query() q: OverviewQueryDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.s.records(
      kind,
      Object.assign(new OverviewQueryDto(), q, { customerId: id }),
      u.id,
      true,
    );
  }
  @Get('customers/:id/lifecycle') @RequirePermissions('crm:customer:read') lifecycle(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() u: AuthUser,
    @Query() q: LifecycleQueryDto,
  ) {
    return this.s.lifecycle(id, u.id, q);
  }
}
