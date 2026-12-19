import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import type { AuthUser } from '@doccrm/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { DocumentSnapshotsService } from './document-snapshots.service';
import { RestoreSnapshotDto, SaveSnapshotDto, SnapshotCommentDto } from './document-snapshot.dto';
@Controller('documents/bindings/:bindingId/snapshots')
export class DocumentSnapshotsController {
  constructor(private readonly service: DocumentSnapshotsService) {}
  @Header('Cache-Control', 'no-store')
  @Get()
  list(@Param('bindingId', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.service.list(id, u.id);
  }
  @Header('Cache-Control', 'no-store')
  @Post('save')
  save(
    @Param('bindingId', ParseUUIDPipe) id: string,
    @CurrentUser() u: AuthUser,
    @Headers('origin') origin: string | undefined,
    @Body() dto: SaveSnapshotDto,
  ) {
    return this.service.request(id, u.id, u.displayName, origin, dto);
  }
  @Header('Cache-Control', 'no-store')
  @Get('requests/:requestId')
  status(
    @Param('bindingId', ParseUUIDPipe) id: string,
    @Param('requestId', ParseUUIDPipe) request: string,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.status(id, u.id, request);
  }
  @Header('Cache-Control', 'no-store')
  @Post('requests/:requestId/retry')
  retry(
    @Param('bindingId', ParseUUIDPipe) id: string,
    @Param('requestId', ParseUUIDPipe) request: string,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.retry(id, u.id, request);
  }
  @Header('Cache-Control', 'no-store')
  @Get('diff')
  diff(
    @Param('bindingId', ParseUUIDPipe) id: string,
    @Query('from', ParseUUIDPipe) from: string,
    @Query('to', ParseUUIDPipe) to: string,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.diff(id, from, to, u.id);
  }
  @Header('Cache-Control', 'no-store')
  @Get(':id/file')
  async file(
    @Param('bindingId', ParseUUIDPipe) binding: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() u: AuthUser,
    @Res() response: Response,
  ) {
    const result = await this.service.file(binding, id, u.id);
    response.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    response.setHeader(
      'Content-Disposition',
      "inline; filename*=UTF-8''" + encodeURIComponent(result.fileName),
    );
    response.setHeader('Cache-Control', 'no-store');
    response.send(result.bytes);
  }
  @Header('Cache-Control', 'no-store')
  @Get(':id')
  detail(
    @Param('bindingId', ParseUUIDPipe) binding: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.detail(binding, id, u.id);
  }
  @Header('Cache-Control', 'no-store')
  @Post(':id/restore')
  restore(
    @Param('bindingId', ParseUUIDPipe) binding: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() u: AuthUser,
    @Body() dto: RestoreSnapshotDto,
  ) {
    return this.service.restore(binding, id, u.id, u.displayName, dto.expectedCurrentVersion);
  }
  @Header('Cache-Control', 'no-store')
  @Get(':id/comments')
  comments(
    @Param('bindingId', ParseUUIDPipe) binding: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() u: AuthUser,
  ) {
    return this.service.comments(binding, u.id, id);
  }
  @Header('Cache-Control', 'no-store')
  @Post('comments')
  comment(
    @Param('bindingId', ParseUUIDPipe) binding: string,
    @CurrentUser() u: AuthUser,
    @Body() dto: SnapshotCommentDto,
  ) {
    return this.service.comment(binding, u.id, u.displayName, dto);
  }
}
