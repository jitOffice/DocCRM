import { DeliveryAssigneesDto } from './delivery.dto';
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
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { AuthUser } from '@doccrm/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { PaginationQueryDto } from '../common/dto/pagination.dto';
import { RequirePermissions } from '../rbac/permission.decorator';
import { TicketService } from './ticket.service';
import { TicketAttachmentsService, TICKET_ATTACHMENT_LIMIT } from './ticket-attachments.service';
import {
  AssignTicketDto,
  CloseTicketDto,
  CreateTicketDto,
  TicketFeedbackDto,
  TicketQueryDto,
  TicketReasonDto,
  UpdateTicketDto,
  TicketStateDto,
} from './ticket.dto';
@Controller('service/tickets')
@ApiBearerAuth()
@ApiTags('service tickets')
@RequirePermissions('ops:ticket:read')
export class TicketController {
  constructor(
    private readonly tickets: TicketService,
    private readonly files: TicketAttachmentsService,
  ) {}
  @Get() list(@Query() q: TicketQueryDto, @CurrentUser() u: AuthUser) {
    return this.tickets.list(q, u.id);
  }
  @Get('stats') stats(@Query() q: TicketQueryDto, @CurrentUser() u: AuthUser) {
    return this.tickets.stats(q, u.id);
  }
  @Post() @RequirePermissions('ops:ticket:create') create(
    @Body() dto: CreateTicketDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.tickets.create(dto, u.id);
  }
  @Get(':id') get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.tickets.detail(id, u.id);
  }
  @Patch(':id') @RequirePermissions('ops:ticket:update') update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTicketDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.tickets.update(id, dto, u.id);
  }
  @Get(':id/assignees') @RequirePermissions('ops:ticket:assign') assignees(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() dto: DeliveryAssigneesDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.tickets.assignees(id, u.id, dto);
  }
  @Post(':id/assign') @RequirePermissions('ops:ticket:assign') assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignTicketDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.tickets.assign(id, dto, u.id);
  }
  @Post(':id/accept') @RequirePermissions('ops:ticket:accept') accept(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TicketReasonDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.tickets.accept(id, dto, u.id);
  }
  @Post(':id/state') @RequirePermissions('ops:ticket:update') state(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TicketStateDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.tickets.state(id, dto, u.id);
  }
  @Post(':id/records') @RequirePermissions('ops:ticket:update') note(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TicketReasonDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.tickets.note(id, dto, u.id);
  }
  @Get(':id/records') records(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: PaginationQueryDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.tickets.records(id, u.id, q.page, q.pageSize);
  }
  @Post(':id/close') @RequirePermissions('ops:ticket:close') close(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CloseTicketDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.tickets.close(id, dto, u.id);
  }
  @Post(':id/feedback') @RequirePermissions('ops:ticket:feedback') feedback(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TicketFeedbackDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.tickets.feedback(id, dto, u.id);
  }
  @Get(':id/attachments') attachments(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() u: AuthUser,
  ) {
    return this.files.list(id, u.id);
  }
  @Post(':id/attachments')
  @RequirePermissions('ops:ticket:update')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: TICKET_ATTACHMENT_LIMIT, files: 1, fields: 2 } }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file', 'expectedVersion', 'reason'],
      properties: {
        file: { type: 'string', format: 'binary' },
        expectedVersion: { type: 'integer' },
        reason: { type: 'string' },
      },
    },
  })
  upload(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TicketReasonDto,
    @UploadedFile() file: { originalname: string; buffer: Buffer } | undefined,
    @CurrentUser() u: AuthUser,
  ) {
    return this.files.upload(id, dto, file, u.id);
  }
  @Get(':id/attachments/:fileId/download') async download(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @CurrentUser() u: AuthUser,
    @Res() res: Response,
  ) {
    const { row, buffer } = await this.files.download(id, fileId, u.id);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      "attachment; filename*=UTF-8''" + encodeURIComponent(row.originalName),
    );
    res.send(buffer);
  }
  @Delete(':id/attachments/:fileId') @RequirePermissions('ops:ticket:update') remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @Body() dto: TicketReasonDto,
    @CurrentUser() u: AuthUser,
  ) {
    return this.files.remove(id, fileId, dto, u.id);
  }
}
