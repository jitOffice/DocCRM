import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  AuthUser,
  PaginatedData,
  RoleDataScopeItem,
  RoleDetail,
  RoleListItem,
  RolePermissionsData,
  UserSummary,
} from '@doccrm/shared';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { buildActorContext } from './actor-context';
import {
  CreateRoleDto,
  RoleListQueryDto,
  SetRoleDataScopesDto,
  SetRolePermissionsDto,
  UpdateRoleDto,
} from './dto/roles.dto';
import { RequirePermissions } from './permission.decorator';
import { RolesService } from './roles.service';

@ApiTags('系统管理 - 角色')
@ApiBearerAuth()
@Controller('admin/roles')
export class RolesController {
  constructor(private readonly rolesService: RolesService) {}

  @Get()
  @RequirePermissions('system:role:read')
  @ApiOperation({ summary: '分页查询角色' })
  list(@Query() query: RoleListQueryDto): Promise<PaginatedData<RoleListItem>> {
    return this.rolesService.list(query);
  }

  @Post()
  @RequirePermissions('system:role:create')
  @ApiOperation({ summary: '创建角色' })
  create(
    @Body() dto: CreateRoleDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<RoleDetail> {
    return this.rolesService.create(dto, buildActorContext(request, user));
  }

  @Get(':id')
  @RequirePermissions('system:role:read')
  @ApiOperation({ summary: '查询角色详情' })
  getById(@Param('id', ParseUUIDPipe) id: string): Promise<RoleDetail> {
    return this.rolesService.getById(id);
  }

  @Patch(':id')
  @RequirePermissions('system:role:update')
  @ApiOperation({ summary: '修改角色' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoleDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<RoleDetail> {
    return this.rolesService.update(id, dto, buildActorContext(request, user));
  }

  @Get(':id/permissions')
  @RequirePermissions('system:role:read')
  @ApiOperation({ summary: '查询角色功能权限' })
  getPermissions(@Param('id', ParseUUIDPipe) id: string): Promise<RolePermissionsData> {
    return this.rolesService.getPermissions(id);
  }

  @Put(':id/permissions')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('system:role:update')
  @ApiOperation({ summary: '替换角色功能权限' })
  setPermissions(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetRolePermissionsDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<RolePermissionsData> {
    return this.rolesService.setPermissions(id, dto, buildActorContext(request, user));
  }

  @Get(':id/data-scopes')
  @RequirePermissions('system:role:read')
  @ApiOperation({ summary: '查询角色数据范围' })
  getDataScopes(@Param('id', ParseUUIDPipe) id: string): Promise<RoleDataScopeItem[]> {
    return this.rolesService.getDataScopes(id);
  }

  @Put(':id/data-scopes')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('system:role:update')
  @ApiOperation({ summary: '替换角色数据范围' })
  setDataScopes(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetRoleDataScopesDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<RoleDataScopeItem[]> {
    return this.rolesService.setDataScopes(id, dto, buildActorContext(request, user));
  }

  @Get(':id/members')
  @RequirePermissions('system:role:read')
  @ApiOperation({ summary: '查询角色成员' })
  getMembers(@Param('id', ParseUUIDPipe) id: string): Promise<UserSummary[]> {
    return this.rolesService.getMembers(id);
  }
}
