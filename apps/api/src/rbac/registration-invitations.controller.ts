import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { ArrayMinSize, ArrayUnique, IsArray, IsIn, IsUUID } from 'class-validator';
import type { AuthUser } from '@doccrm/shared';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from './permission.decorator';
import { RegistrationInvitationsService } from './registration-invitations.service';
import { buildActorContext } from './actor-context';
export class CreateInvitationDto {
  @IsUUID('4') departmentId!: string;
  @IsArray() @ArrayMinSize(1) @ArrayUnique() @IsUUID('4', { each: true }) roleIds!: string[];
  @IsIn([1, 24, 72, 168]) expiresInHours!: number;
}
@Controller('admin/registration-invitations')
export class RegistrationInvitationsController {
  constructor(private readonly invitations: RegistrationInvitationsService) {}
  @Post()
  @RequirePermissions('system:user:create', 'system:role:assign')
  create(@Body() dto: CreateInvitationDto, @CurrentUser() user: AuthUser, @Req() request: Request) {
    return this.invitations.create(dto, buildActorContext(request, user));
  }
  @Get()
  @RequirePermissions('system:user:create', 'system:role:assign')
  list(@CurrentUser() user: AuthUser) {
    return this.invitations.list(user.id);
  }
  @Delete(':id')
  @RequirePermissions('system:user:create', 'system:role:assign')
  revoke(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ) {
    return this.invitations.revoke(id, buildActorContext(request, user));
  }
}
