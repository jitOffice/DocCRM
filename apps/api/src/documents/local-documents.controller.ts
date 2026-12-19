import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@doccrm/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { MAX_DOCUMENT_BYTES } from './document-parser';
import {
  LocalDocumentQueryDto,
  UpdateLocalDocumentDto,
  UploadLocalDocumentDto,
} from './local-document.dto';
import { LocalDocumentsService, type UploadedDocument } from './local-documents.service';

@ApiTags('local documents')
@ApiBearerAuth()
@Controller('documents/local')
export class LocalDocumentsController {
  constructor(private readonly service: LocalDocumentsService) {}
  @Get() @Header('Cache-Control', 'no-store') list(
    @Query() query: LocalDocumentQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.list(query, user.id);
  }
  @Get('search') @Header('Cache-Control', 'no-store') search(
    @Query() query: LocalDocumentQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.search(query, user.id);
  }
  @Post()
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file', 'businessType', 'businessId', 'name', 'category'],
      properties: {
        file: { type: 'string', format: 'binary' },
        businessType: { type: 'string', enum: ['lead', 'customer', 'opportunity', 'contract'] },
        businessId: { type: 'string', format: 'uuid' },
        name: { type: 'string', maxLength: 191 },
        category: { type: 'string' },
        previousVersionId: { type: 'string', format: 'uuid' },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1, fields: 6, fieldSize: 1024, parts: 8 },
    }),
  )
  upload(
    @Body() dto: UploadLocalDocumentDto,
    @UploadedFile() file: UploadedDocument | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.upload(dto, file, user.id);
  }
  @Get(':id') @Header('Cache-Control', 'no-store') get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.get(id, user.id);
  }
  @Get(':id/chunks') @Header('Cache-Control', 'no-store') chunks(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: LocalDocumentQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.chunks(id, query, user.id);
  }
  @Get(':id/download')
  async download(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Res() response: Response,
  ) {
    const { document, bytes } = await this.service.download(id, user.id);
    response.setHeader('Content-Type', 'application/octet-stream');
    response.setHeader(
      'Content-Disposition',
      "attachment; filename*=UTF-8''" + encodeURIComponent(document.originalName),
    );
    response.setHeader('Cache-Control', 'no-store');
    response.send(bytes);
  }
  @Get(':id/collaboration-file')
  @Header('Cache-Control', 'no-store')
  async collaborationFile(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Res() response: Response,
  ) {
    const { bytes } = await this.service.collaborationFile(id, user.id);
    response
      .type('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
      .send(bytes);
  }

  @Post(':id/reindex') retry(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.retry(id, user.id);
  }
  @Patch(':id') update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLocalDocumentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.update(id, dto, user.id);
  }
  @Delete(':id') remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.service.remove(id, user.id);
  }
}
