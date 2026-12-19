import { Body, Controller, Headers, Param, ParseUUIDPipe, Post, Get, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@doccrm/shared';
import type { Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { LocalDocumentPreviewDto } from './local-document-preview.dto';
import { LocalDocumentPreviewService } from './local-document-preview.service';

@ApiTags('local document preview')
@ApiBearerAuth()
@Controller('documents/local')
export class LocalDocumentPreviewController {
  constructor(private readonly preview: LocalDocumentPreviewService) {}

  @Post(':id/preview-authorization')
  async authorize(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() scope: LocalDocumentPreviewDto,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'private, no-store');
    return this.preview.authorize(id, scope, user.id);
  }

  @Get(':id/preview')
  async file(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('x-document-preview-token') token: string | undefined,
    @CurrentUser() user: AuthUser,
    @Res() response: Response,
  ) {
    const { document, bytes, format } = await this.preview.file(id, token, user.id);
    response.setHeader('Content-Type', format.mimeType);
    response.setHeader(
      'Content-Disposition',
      "attachment; filename*=UTF-8''" + encodeURIComponent(document.originalName),
    );
    response.setHeader('Content-Length', bytes.length);
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.send(bytes);
  }
}
