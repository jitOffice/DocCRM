import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@doccrm/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../rbac/permission.decorator';
import { AiProviderService } from './ai-provider.service';
import { AiLogQueryDto, SaveAiProviderDto, SavePersonalAiProviderDto } from './ai-provider.dto';

@ApiTags('AI providers')
@ApiBearerAuth()
@Controller('ai')
export class AiProviderController {
  constructor(private readonly service: AiProviderService) {}
  @Get('providers') @RequirePermissions('ai:provider:read') list() {
    return this.service.list();
  }
  @Post('providers') @RequirePermissions('ai:provider:manage') create(
    @Body() dto: SaveAiProviderDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.save(dto, user.id);
  }
  @Put('providers/:id') @RequirePermissions('ai:provider:manage') update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveAiProviderDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.save(dto, user.id, id);
  }
  @Post('providers/:id/default') @RequirePermissions('ai:provider:manage') makeDefault(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.setDefault(id, user.id);
  }
  @Post('providers/:id/test') @RequirePermissions('ai:provider:test') async test(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    try {
      return await this.service.test(id, user.id);
    } catch (error) {
      return {
        success: false,
        errorCode:
          error instanceof Error && /^[A-Z_]+$/.test(error.message)
            ? error.message
            : 'PROVIDER_UNAVAILABLE',
      };
    }
  }
  @Get('personal-settings')
  @RequirePermissions('ai:workspace:use')
  personalSettings(@CurrentUser() user: AuthUser) {
    return this.service.personalSettings(user.id);
  }
  @Put('personal-settings/:provider')
  @RequirePermissions('ai:workspace:use')
  savePersonal(
    @Param('provider') provider: string,
    @Body() dto: SavePersonalAiProviderDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.savePersonal(user.id, provider, dto);
  }
  @Post('personal-settings/:provider/test')
  @RequirePermissions('ai:workspace:use')
  testPersonal(
    @Param('provider') provider: string,
    @Body() dto: SavePersonalAiProviderDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.testPersonalConnection(user.id, provider, dto);
  }
  @Post('personal-settings/:provider/activate')
  @RequirePermissions('ai:workspace:use')
  activatePersonal(@Param('provider') provider: string, @CurrentUser() user: AuthUser) {
    return this.service.activatePersonal(user.id, provider);
  }
  @Post('personal-settings/disable')
  @RequirePermissions('ai:workspace:use')
  disablePersonal(@CurrentUser() user: AuthUser) {
    return this.service.disablePersonal(user.id);
  }
  @Delete('personal-settings/:provider')
  @RequirePermissions('ai:workspace:use')
  removePersonal(@Param('provider') provider: string, @CurrentUser() user: AuthUser) {
    return this.service.removePersonal(user.id, provider);
  }
  @Get('availability') @RequirePermissions('ai:workspace:use') availability(
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.availability(user.id);
  }
  @Get('calls') @RequirePermissions('ai:logs:read') logs(
    @Query() query: AiLogQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.logs(query, user.id);
  }
}
