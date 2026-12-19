import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@doccrm/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import {
  DocumentSessionDto,
  DocumentImportAttemptDto,
  CreateDocumentBindingDto,
  CreateLocalDocumentBindingDto,
  CreateRemoteDocumentDto,
  DocumentBindingQueryDto,
  UpdateDocumentBindingDto,
} from './document-bindings.dto';
import { DocumentBindingsService } from './document-bindings.service';

@ApiTags('business documents')
@ApiBearerAuth()
@Controller('documents/bindings')
export class DocumentBindingsController {
  constructor(private readonly service: DocumentBindingsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: '查询业务对象关联的协同文档' })
  list(@CurrentUser() user: AuthUser, @Query() query: DocumentBindingQueryDto) {
    return this.service.list(query, user.id);
  }

  @Get('workspace')
  @Header('Cache-Control', 'no-store')
  workspace(@CurrentUser() user: AuthUser, @Query() query: DocumentBindingQueryDto) {
    return this.service.workspace(query, user.id);
  }

  @Post()
  @ApiOperation({ summary: '将已存在的 JitWord 文档关联到业务对象' })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateDocumentBindingDto) {
    return this.service.create(dto, user.id);
  }

  @Post('from-local-document')
  @ApiOperation({ summary: '将已授权的本地 DOCX 附件导入协同文档' })
  createFromLocalDocument(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateLocalDocumentBindingDto,
    @Headers('origin') origin?: string,
  ) {
    return this.service.createFromLocalDocument(dto, user.id, origin);
  }

  @Post('remote')
  @ApiOperation({ summary: '创建宿主管理的协同文档并关联当前业务对象' })
  createRemote(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateRemoteDocumentDto,
    @Headers('origin') origin?: string,
  ) {
    return this.service.createRemote(dto, user.id, origin);
  }

  @Patch(':id')
  @ApiOperation({ summary: '更新业务文档关联的展示信息，不修改远端文档' })
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDocumentBindingDto,
  ) {
    return this.service.update(id, dto, user.id);
  }

  @Get(':id/permission')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: '重新核验当前用户对协同文档的业务访问权限' })
  getPermission(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.getPermission(id, user.id);
  }

  @Post(':id/session')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: '按当前 CRM 业务权限签发一次性 JitWord 访问票据' })
  issueSession(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DocumentSessionDto,
    @Headers('origin') origin?: string,
  ) {
    return this.service.issueSession(id, user.id, user.displayName, origin, dto.importAttemptId);
  }

  @Post(':id/session/:sessionId/revoke')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: '关闭当前用户的协同文档会话并触发远端撤销' })
  revokeSession(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
  ) {
    return this.service.revokeSession(id, sessionId, user.id);
  }

  @Post(':id/source/:sourceId/start')
  startImport(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sourceId', ParseUUIDPipe) sourceId: string,
  ) {
    return this.service.startLocalDocumentImport(id, sourceId, user.id);
  }

  @Post(':id/source/:sourceId/fail')
  failImport(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sourceId', ParseUUIDPipe) sourceId: string,
    @Body() dto: DocumentImportAttemptDto,
  ) {
    return this.service.failLocalDocumentImport(id, sourceId, user.id, dto.importAttemptId);
  }

  @Post(':id/source/:sourceId/complete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '确认本地 DOCX 附件已成功导入协同文档' })
  completeLocalDocumentImport(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sourceId', ParseUUIDPipe) sourceId: string,
    @Body() dto: DocumentImportAttemptDto,
    @Headers('origin') origin?: string,
  ) {
    return this.service.completeLocalDocumentImport(
      id,
      sourceId,
      user.id,
      dto.importAttemptId,
      origin,
    );
  }

  @Post(':id/archive')
  @ApiOperation({ summary: '解除业务对象与文档的关联，保留历史记录并撤销现有会话' })
  archive(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.archive(id, user.id);
  }
}
