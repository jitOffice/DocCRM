import { OrganizationAccessService } from './organization-access.service';
import {
  Body,
  Controller,
  Delete,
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
  DepartmentDetail,
  DepartmentNode,
  DepartmentSummary,
  UserSummary,
} from '@doccrm/shared';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { buildActorContext } from './actor-context';
import { DepartmentsService } from './departments.service';
import {
  AddDepartmentMembersDto,
  CreateDepartmentDto,
  DepartmentListQueryDto,
  UpdateDepartmentDto,
} from './dto/departments.dto';
import { RequirePermissions } from './permission.decorator';

@ApiTags('系统管理 - 组织架构')
@ApiBearerAuth()
@Controller('admin/departments')
export class DepartmentsController {
  constructor(private readonly departmentsService: DepartmentsService, private readonly access: OrganizationAccessService) {}

  @Get()
  @RequirePermissions('system:department:read')
  @ApiOperation({ summary: '查询组织架构树或扁平列表' })
  async list(@Query() query: DepartmentListQueryDto, @CurrentUser() user: AuthUser): Promise<DepartmentNode[] | DepartmentSummary[]> {
    return this.departmentsService.list(query, await this.access.departmentIds(user.id));
  }

  @Post()
  @RequirePermissions('system:department:create')
  @ApiOperation({ summary: '创建公司、部门或团队' })
  async create(
    @Body() dto: CreateDepartmentDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<DepartmentDetail> {
    await this.access.department(user.id, dto.parentId);
    if (dto.leaderId) await this.access.user(user.id, dto.leaderId, true);
    return this.departmentsService.create(dto, buildActorContext(request, user));
  }

  @Get(':id')
  @RequirePermissions('system:department:read')
  @ApiOperation({ summary: '查询组织详情' })
  async getById(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser): Promise<DepartmentDetail> {
    await this.access.department(user.id, id);
    return this.departmentsService.getById(id);
  }

  @Patch(':id')
  @RequirePermissions('system:department:update')
  @ApiOperation({ summary: '修改组织信息或调整上下级关系' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDepartmentDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<DepartmentDetail> {
    await this.access.department(user.id, id);
    if (dto.parentId !== undefined) await this.access.department(user.id, dto.parentId);
    if (dto.leaderId) await this.access.user(user.id, dto.leaderId, true);
    return this.departmentsService.update(id, dto, buildActorContext(request, user));
  }

  @Post(':id/disable')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('system:department:disable')
  @ApiOperation({ summary: '停用组织' })
  async disable(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<DepartmentDetail> {
    await this.access.department(user.id, id);
    return this.departmentsService.disable(id, buildActorContext(request, user));
  }

  @Post(':id/enable')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('system:department:disable')
  @ApiOperation({ summary: '启用组织' })
  async enable(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<DepartmentDetail> {
    await this.access.department(user.id, id);
    return this.departmentsService.enable(id, buildActorContext(request, user));
  }

  @Delete(':id')
  @RequirePermissions('system:department:disable')
  @ApiOperation({ summary: '删除空组织（有子组织或成员时拒绝）' })
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<{ id: string; deleted: true }> {
    await this.access.department(user.id, id);
    await this.departmentsService.remove(id, buildActorContext(request, user));
    return { id, deleted: true };
  }

  @Get(':id/members')
  @RequirePermissions('system:department:read')
  @ApiOperation({ summary: '查询组织成员' })
  async getMembers(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser): Promise<UserSummary[]> {
    await this.access.department(user.id, id);
    return this.departmentsService.getMembers(id);
  }

  @Post(':id/members')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('system:department:update')
  @ApiOperation({ summary: '添加团队成员' })
  async addMembers(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddDepartmentMembersDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<UserSummary[]> {
    await this.access.department(user.id, id);
    for (const userId of dto.userIds) await this.access.user(user.id, userId, true);
    return this.departmentsService.addMembers(id, dto, buildActorContext(request, user));
  }

  @Delete(':id/members/:userId')
  @RequirePermissions('system:department:update')
  @ApiOperation({ summary: '移除团队成员' })
  async removeMember(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<UserSummary[]> {
    await this.access.department(user.id, id);
    await this.access.user(user.id, userId, true);
    return this.departmentsService.removeMember(id, userId, buildActorContext(request, user));
  }
}
