import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@doccrm/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../rbac/permission.decorator';
import { CrmService } from './crm.service';
import {
  CrmListDto,
  ConvertLeadDto,
  ChangeStageDto,
  ShareCrmDto,
  CreateCustomerDto,
  UpdateCustomerDto,
  CreateContactDto,
  UpdateContactDto,
  CreateLeadDto,
  UpdateLeadDto,
  CreateOpportunityDto,
  UpdateOpportunityDto,
  CreateTaskDto,
  UpdateTaskDto,
  CreateActivityDto,
  UpdateActivityDto,
} from './crm.dto';

@ApiTags('customers')
@ApiBearerAuth()
@Controller('customers')
export class CustomerController {
  constructor(private readonly crm: CrmService) {}
  @Get() @RequirePermissions('crm:customer:read') list(
    @CurrentUser() u: AuthUser,
    @Query() q: CrmListDto,
  ) {
    return this.crm.list('customer', u.id, q);
  }
  @Get(':id') @RequirePermissions('crm:customer:read') get(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.crm.get('customer', id, u.id);
  }
  @Post() @RequirePermissions('crm:customer:create') create(
    @CurrentUser() u: AuthUser,
    @Body() dto: CreateCustomerDto,
  ) {
    return this.crm.save('customer', dto, u.id);
  }
  @Patch(':id') @RequirePermissions('crm:customer:update') update(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCustomerDto,
  ) {
    return this.crm.save('customer', dto, u.id, id);
  }
  @Delete(':id') @RequirePermissions('crm:customer:delete') remove(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.crm.remove('customer', id, u.id);
  }
  @Get(':id/history') @RequirePermissions('crm:customer:read') history(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: CrmListDto,
  ) {
    return this.crm.history('customer', id, u.id, q);
  }
  @Get(':id/shares') @RequirePermissions('crm:customer:share') shares(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.crm.listShares('customer', id, u.id);
  }
  @Post(':id/shares') @RequirePermissions('crm:customer:share') share(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ShareCrmDto,
  ) {
    return this.crm.share('customer', id, dto, u.id);
  }
  @Delete(':id/shares/:shareId') @RequirePermissions('crm:customer:share') revokeShare(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('shareId', ParseUUIDPipe) shareId: string,
  ) {
    return this.crm.revokeShare('customer', id, shareId, u.id);
  }
}

@ApiTags('contacts')
@ApiBearerAuth()
@Controller('contacts')
export class ContactController {
  constructor(private readonly crm: CrmService) {}
  @Get() @RequirePermissions('crm:contact:read') list(
    @CurrentUser() u: AuthUser,
    @Query() q: CrmListDto,
  ) {
    return this.crm.list('contact', u.id, q);
  }
  @Get(':id') @RequirePermissions('crm:contact:read') get(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.crm.get('contact', id, u.id);
  }
  @Post() @RequirePermissions('crm:contact:create') create(
    @CurrentUser() u: AuthUser,
    @Body() dto: CreateContactDto,
  ) {
    return this.crm.save('contact', dto, u.id);
  }
  @Patch(':id') @RequirePermissions('crm:contact:update') update(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateContactDto,
  ) {
    return this.crm.save('contact', dto, u.id, id);
  }
  @Delete(':id') @RequirePermissions('crm:contact:delete') remove(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.crm.remove('contact', id, u.id);
  }
  @Get(':id/history') @RequirePermissions('crm:contact:read') history(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: CrmListDto,
  ) {
    return this.crm.history('contact', id, u.id, q);
  }
  @Get(':id/shares') @RequirePermissions('crm:contact:share') shares(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.crm.listShares('contact', id, u.id);
  }
  @Post(':id/shares') @RequirePermissions('crm:contact:share') share(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ShareCrmDto,
  ) {
    return this.crm.share('contact', id, dto, u.id);
  }
  @Delete(':id/shares/:shareId') @RequirePermissions('crm:contact:share') revokeShare(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('shareId', ParseUUIDPipe) shareId: string,
  ) {
    return this.crm.revokeShare('contact', id, shareId, u.id);
  }
}

@ApiTags('leads')
@ApiBearerAuth()
@Controller('leads')
export class LeadController {
  constructor(private readonly crm: CrmService) {}
  @Get() @RequirePermissions('crm:lead:read') list(
    @CurrentUser() u: AuthUser,
    @Query() q: CrmListDto,
  ) {
    return this.crm.list('lead', u.id, q);
  }
  @Get('sources') @RequirePermissions('crm:lead:read') leadSources(
    @CurrentUser() u: AuthUser,
    @Query() q: CrmListDto,
  ) {
    return this.crm.leadSources(u.id, q);
  }
  @Get(':id') @RequirePermissions('crm:lead:read') get(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.crm.get('lead', id, u.id);
  }
  @Post() @RequirePermissions('crm:lead:create') create(
    @CurrentUser() u: AuthUser,
    @Body() dto: CreateLeadDto,
  ) {
    return this.crm.save('lead', dto, u.id);
  }
  @Patch(':id') @RequirePermissions('crm:lead:update') update(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLeadDto,
  ) {
    return this.crm.save('lead', dto, u.id, id);
  }
  @Delete(':id') @RequirePermissions('crm:lead:delete') remove(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.crm.remove('lead', id, u.id);
  }
  @Get(':id/history') @RequirePermissions('crm:lead:read') history(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: CrmListDto,
  ) {
    return this.crm.history('lead', id, u.id, q);
  }
  @Get(':id/shares') @RequirePermissions('crm:lead:share') shares(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.crm.listShares('lead', id, u.id);
  }
  @Post(':id/shares') @RequirePermissions('crm:lead:share') share(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ShareCrmDto,
  ) {
    return this.crm.share('lead', id, dto, u.id);
  }
  @Delete(':id/shares/:shareId') @RequirePermissions('crm:lead:share') revokeShare(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('shareId', ParseUUIDPipe) shareId: string,
  ) {
    return this.crm.revokeShare('lead', id, shareId, u.id);
  }
  @Post(':id/convert') @RequirePermissions('crm:lead:update') convert(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConvertLeadDto,
  ) {
    return this.crm.convert(id, dto, u.id);
  }
}

@ApiTags('opportunities')
@ApiBearerAuth()
@Controller('opportunities')
export class OpportunityController {
  constructor(private readonly crm: CrmService) {}
  @Get() @RequirePermissions('crm:opportunity:read') list(
    @CurrentUser() u: AuthUser,
    @Query() q: CrmListDto,
  ) {
    return this.crm.list('opportunity', u.id, q);
  }
  @Get('board') @RequirePermissions('crm:opportunity:read') opportunityBoard(
    @CurrentUser() u: AuthUser,
    @Query() q: CrmListDto,
  ) {
    return this.crm.opportunityBoard(u.id, q);
  }
  @Get(':id') @RequirePermissions('crm:opportunity:read') get(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.crm.get('opportunity', id, u.id);
  }
  @Post() @RequirePermissions('crm:opportunity:create') create(
    @CurrentUser() u: AuthUser,
    @Body() dto: CreateOpportunityDto,
  ) {
    return this.crm.save('opportunity', dto, u.id);
  }
  @Patch(':id') @RequirePermissions('crm:opportunity:update') update(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOpportunityDto,
  ) {
    return this.crm.save('opportunity', dto, u.id, id);
  }
  @Delete(':id') @RequirePermissions('crm:opportunity:delete') remove(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.crm.remove('opportunity', id, u.id);
  }
  @Get(':id/history') @RequirePermissions('crm:opportunity:read') history(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: CrmListDto,
  ) {
    return this.crm.history('opportunity', id, u.id, q);
  }
  @Get(':id/shares') @RequirePermissions('crm:opportunity:share') shares(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.crm.listShares('opportunity', id, u.id);
  }
  @Post(':id/shares') @RequirePermissions('crm:opportunity:share') share(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ShareCrmDto,
  ) {
    return this.crm.share('opportunity', id, dto, u.id);
  }
  @Delete(':id/shares/:shareId') @RequirePermissions('crm:opportunity:share') revokeShare(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('shareId', ParseUUIDPipe) shareId: string,
  ) {
    return this.crm.revokeShare('opportunity', id, shareId, u.id);
  }

  @Post(':id/stage') @RequirePermissions('crm:opportunity:update') stage(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeStageDto,
  ) {
    return this.crm.stage(id, dto, u.id);
  }
}

@ApiTags('tasks')
@ApiBearerAuth()
@Controller('tasks')
export class TaskController {
  constructor(private readonly crm: CrmService) {}
  @Get() @RequirePermissions('crm:task:read') list(
    @CurrentUser() u: AuthUser,
    @Query() q: CrmListDto,
  ) {
    return this.crm.list('task', u.id, q);
  }
  @Get(':id') @RequirePermissions('crm:task:read') get(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.crm.get('task', id, u.id);
  }
  @Post() @RequirePermissions('crm:task:create') create(
    @CurrentUser() u: AuthUser,
    @Body() dto: CreateTaskDto,
  ) {
    return this.crm.save('task', dto, u.id);
  }
  @Patch(':id') @RequirePermissions('crm:task:update') update(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTaskDto,
  ) {
    return this.crm.save('task', dto, u.id, id);
  }
  @Delete(':id') @RequirePermissions('crm:task:delete') remove(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.crm.remove('task', id, u.id);
  }
  @Get(':id/history') @RequirePermissions('crm:task:read') history(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: CrmListDto,
  ) {
    return this.crm.history('task', id, u.id, q);
  }
  @Get(':id/shares') @RequirePermissions('crm:task:share') shares(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.crm.listShares('task', id, u.id);
  }
  @Post(':id/shares') @RequirePermissions('crm:task:share') share(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ShareCrmDto,
  ) {
    return this.crm.share('task', id, dto, u.id);
  }
  @Delete(':id/shares/:shareId') @RequirePermissions('crm:task:share') revokeShare(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('shareId', ParseUUIDPipe) shareId: string,
  ) {
    return this.crm.revokeShare('task', id, shareId, u.id);
  }
}

@ApiTags('activities')
@ApiBearerAuth()
@Controller('activities')
export class ActivityController {
  constructor(private readonly crm: CrmService) {}
  @Get() @RequirePermissions('crm:activity:read') list(
    @CurrentUser() u: AuthUser,
    @Query() q: CrmListDto,
  ) {
    return this.crm.list('activity', u.id, q);
  }
  @Get(':id') @RequirePermissions('crm:activity:read') get(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.crm.get('activity', id, u.id);
  }
  @Post() @RequirePermissions('crm:activity:create') create(
    @CurrentUser() u: AuthUser,
    @Body() dto: CreateActivityDto,
  ) {
    return this.crm.save('activity', dto, u.id);
  }
  @Patch(':id') @RequirePermissions('crm:activity:update') update(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateActivityDto,
  ) {
    return this.crm.save('activity', dto, u.id, id);
  }
  @Delete(':id') @RequirePermissions('crm:activity:delete') remove(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.crm.remove('activity', id, u.id);
  }
  @Get(':id/history') @RequirePermissions('crm:activity:read') history(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: CrmListDto,
  ) {
    return this.crm.history('activity', id, u.id, q);
  }
  @Get(':id/shares') @RequirePermissions('crm:activity:share') shares(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.crm.listShares('activity', id, u.id);
  }
  @Post(':id/shares') @RequirePermissions('crm:activity:share') share(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ShareCrmDto,
  ) {
    return this.crm.share('activity', id, dto, u.id);
  }
  @Delete(':id/shares/:shareId') @RequirePermissions('crm:activity:share') revokeShare(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('shareId', ParseUUIDPipe) shareId: string,
  ) {
    return this.crm.revokeShare('activity', id, shareId, u.id);
  }
}

import { DashboardService } from '../lifecycle/dashboard.service';
import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
class DashboardQueryDto {
  @ApiPropertyOptional({ enum: ['SELF', 'TEAM', 'ALL'] })
  @IsOptional()
  @IsIn(['SELF', 'TEAM', 'ALL'])
  perspective?: 'SELF' | 'TEAM' | 'ALL';
}
@ApiTags('reports')
@ApiBearerAuth()
@Controller('reports')
export class ReportsController {
  constructor(private readonly crm: DashboardService) {}
  @Get('dashboard') dashboard(@CurrentUser() u: AuthUser, @Query() q: DashboardQueryDto) {
    return this.crm.dashboard(u.id, q.perspective);
  }
}

class OwnerQueryDto extends CrmListDto {
  @ApiPropertyOptional({
    enum: [
      'customer',
      'contact',
      'lead',
      'opportunity',
      'task',
      'activity',
      'quote',
      'contract',
      'payment',
    ],
  })
  @IsIn([
    'customer',
    'contact',
    'lead',
    'opportunity',
    'task',
    'activity',
    'quote',
    'contract',
    'payment',
  ])
  resource!:
    | 'customer'
    | 'contact'
    | 'lead'
    | 'opportunity'
    | 'task'
    | 'activity'
    | 'quote'
    | 'contract'
    | 'payment';
  @ApiPropertyOptional({ enum: ['create', 'update'] })
  @IsOptional()
  @IsIn(['create', 'update'])
  action: 'create' | 'update' = 'create';
  @ApiPropertyOptional({ description: '编辑场景下的当前业务记录，用于校验真实可转交范围' })
  @IsOptional()
  @IsUUID('all', { message: '请选择有效的业务记录' })
  recordId?: string;
}
class OwnerPreviewQueryDto {
  @ApiPropertyOptional({
    enum: ['customer', 'contact', 'lead', 'opportunity', 'task', 'activity'],
  })
  @IsIn(['customer', 'contact', 'lead', 'opportunity', 'task', 'activity'])
  resource!: 'customer' | 'contact' | 'lead' | 'opportunity' | 'task' | 'activity';
  @ApiPropertyOptional()
  @IsUUID('all', { message: '请选择有效的业务记录' })
  id!: string;
  @ApiPropertyOptional()
  @IsUUID('all', { message: '请选择有效的负责人' })
  ownerId!: string;
}
@ApiTags('crm')
@ApiBearerAuth()
@Controller('crm')
export class CrmDirectoryController {
  constructor(private readonly crm: CrmService) {}
  @Get('collaborators') collaborators(@CurrentUser() u: AuthUser, @Query() q: OwnerQueryDto) {
    return this.crm.collaborators(q.resource, u.id, q);
  }
  @Get('owners') owners(@CurrentUser() u: AuthUser, @Query() q: OwnerQueryDto) {
    return this.crm.owners(q.resource, u.id, q, q.action);
  }
  @Get('owners/preview') ownerPreview(
    @CurrentUser() u: AuthUser,
    @Query() q: OwnerPreviewQueryDto,
  ) {
    return this.crm.previewOwnerTransfer(q.resource, q.id, q.ownerId, u.id);
  }
}
