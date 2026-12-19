import { OrganizationAccessService } from './organization-access.service';
import {
  Body,
  Delete,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  AuthUser,
  PaginatedData,
  RegistrationHistoryItem,
  UserDetail,
  UserSummary,
} from '@doccrm/shared';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AdminUsersService } from './admin-users.service';
import { buildActorContext } from './actor-context';
import {
  AssignUserRolesDto,
  ApproveRegistrationDto,
  CreateUserDto,
  UpdateUserDto,
  RejectRegistrationDto,
  ResetUserPasswordDto,
  UserListQueryDto,
} from './dto/admin-users.dto';
import { RequirePermissions } from './permission.decorator';

@ApiTags('系统管理 - 用户')
@ApiBearerAuth()
@Controller('admin/users')
export class AdminUsersController {
  constructor(private readonly adminUsersService: AdminUsersService, private readonly access: OrganizationAccessService) {}

  @Get()
  @RequirePermissions('system:user:read')
  @ApiOperation({ summary: '分页查询用户' })
  async list(@Query() query: UserListQueryDto, @CurrentUser() user: AuthUser): Promise<PaginatedData<UserSummary>> {
    if (query.departmentId) await this.access.department(user.id, query.departmentId);
    return this.adminUsersService.list(query, await this.access.departmentIds(user.id));
  }

  @Post()
  @RequirePermissions('system:user:create')
  @ApiOperation({ summary: '创建用户' })
  async create(
    @Body() dto: CreateUserDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<UserDetail> {
    await this.access.department(user.id, dto.primaryDepartmentId);
    await this.access.roles(user.id, dto.roleIds ?? []);
    return this.adminUsersService.create(dto, buildActorContext(request, user));
  }

  @Get(':id')
  @RequirePermissions('system:user:read')
  @ApiOperation({ summary: '查询用户详情' })
  async getById(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser): Promise<UserDetail> {
    await this.access.user(user.id, id);
    return this.adminUsersService.getById(id);
  }

  @Patch(':id')
  @RequirePermissions('system:user:update')
  @ApiOperation({ summary: '修改用户' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<UserDetail> {
    await this.access.user(user.id, id, true);
    if (dto.primaryDepartmentId !== undefined) await this.access.department(user.id, dto.primaryDepartmentId);
    return this.adminUsersService.update(id, dto, buildActorContext(request, user));
  }

  @Post(':id/reset-password')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('system:user:reset-password')
  @ApiOperation({ summary: '系统管理员重置用户密码并撤销其会话' })
  async resetPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResetUserPasswordDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<{ success: true }> {
    await this.access.user(user.id, id, true);
    return this.adminUsersService.resetPassword(id, dto, buildActorContext(request, user));
  }

  @Post(':id/disable')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('system:user:disable')
  @ApiOperation({ summary: '停用用户并撤销其有效会话' })
  async disable(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<UserDetail> {
    await this.access.user(user.id, id, true);
    return this.adminUsersService.disable(id, buildActorContext(request, user));
  }

  @Post(':id/enable')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('system:user:disable')
  @ApiOperation({ summary: '启用用户' })
  async enable(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<UserDetail> {
    await this.access.user(user.id, id, true);
    return this.adminUsersService.enable(id, buildActorContext(request, user));
  }

  @Post(':id/approve-registration')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('system:user:disable', 'system:user:update', 'system:role:assign')
  @ApiOperation({ summary: '由系统管理员审核通过自助注册申请' })
  async approveRegistration(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveRegistrationDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<UserDetail> {
    await this.access.user(user.id, id, true);
    await this.access.department(user.id, dto.primaryDepartmentId);
    await this.access.roles(user.id, dto.roleIds ?? []);
    return this.adminUsersService.approveRegistration(id, dto, buildActorContext(request, user));
  }

  @Post(':id/reject-registration')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('system:user:disable')
  @ApiOperation({ summary: '由系统管理员拒绝自助注册申请并记录拒绝原因' })
  async rejectRegistration(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectRegistrationDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<UserDetail> {
    await this.access.user(user.id, id, true);
    return this.adminUsersService.rejectRegistration(id, dto, buildActorContext(request, user));
  }

  @Get(':id/registration-history')
  @RequirePermissions('system:user:read')
  @ApiOperation({ summary: '查询该邮箱账号的全部注册申请与审核历史' })
  async registrationHistory(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<RegistrationHistoryItem[]> {
    await this.access.user(user.id, id);
    return this.adminUsersService.getRegistrationHistory(id);
  }

  @Delete(':id')
  @RequirePermissions('system:user:disable')
  async remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Req() request: Request): Promise<{ id: string; deleted: true }> {
    await this.access.user(user.id, id, true);
    return this.adminUsersService.remove(id, buildActorContext(request, user));
  }

  @Post(':id/roles')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('system:role:assign')
  @ApiOperation({ summary: '替换用户角色' })
  async setRoles(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignUserRolesDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<UserDetail> {
    await this.access.user(user.id, id, true);
    await this.access.roles(user.id, dto.roleIds ?? []);
    return this.adminUsersService.setRoles(id, dto, buildActorContext(request, user));
  }
}
