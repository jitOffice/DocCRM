import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Process, Processor, InjectQueue } from '@nestjs/bull';
import type { OnModuleInit } from '@nestjs/common';
import type { Job, Queue } from 'bull';
import type { AuthUser } from '@doccrm/shared';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../rbac/permission.decorator';
import { AiWorkspaceService, AI_QUEUE } from './ai-workspace.service';
import { AiToolsService } from './ai-tools.service';
import { AiLogQueryDto } from './ai-provider.dto';
import {
  AskAiDto,
  CreateAiTaskDraftDto,
  CreateAiTaskDto,
  ConfirmAiDraftDto,
} from './ai-workspace.dto';
@Controller('ai')
@ApiBearerAuth()
@ApiTags('AI workspace')
@RequirePermissions('ai:workspace:use')
export class AiWorkspaceController {
  constructor(
    private readonly service: AiWorkspaceService,
    private readonly tools: AiToolsService,
  ) {}
  @Get('tools') catalog(@CurrentUser() user: AuthUser) {
    return this.tools.catalog(user.id);
  }
  @Get('conversations') conversations(
    @CurrentUser() user: AuthUser,
    @Query() query: AiLogQueryDto,
  ) {
    return this.service.conversations(user.id, query);
  }
  @Get('conversations/:id/runs') runs(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Query() query: AiLogQueryDto,
  ) {
    return this.service.runs(id, user.id, query);
  }
  @Post('runs') ask(@Body() dto: AskAiDto, @CurrentUser() user: AuthUser) {
    return this.service.ask(dto, user.id);
  }
  @Get('runs/:id') get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.service.get(id, user.id);
  }
  @Post('runs/:id/cancel') cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.cancel(id, user.id);
  }
  @Post('runs/:id/regenerate') regenerate(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.regenerate(id, user.id);
  }
  @Post('runs/:id/tasks')
  @RequirePermissions('crm:task:create')
  createTask(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateAiTaskDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.createTask(id, dto, user.id);
  }
  @Post('runs/:id/task-suggestion')
  @RequirePermissions('crm:task:create')
  suggestTask(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.service.suggestTask(id, user.id);
  }
  @Get('tasks/:taskId/source')
  @RequirePermissions('crm:task:read')
  taskSource(@Param('taskId', ParseUUIDPipe) taskId: string, @CurrentUser() user: AuthUser) {
    return this.service.taskSource(taskId, user.id);
  }
  @Post('runs/:id/drafts') draft(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateAiTaskDraftDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.createDraft(id, dto, user.id);
  }
  @Get('runs/:id/drafts') drafts(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.drafts(id, user.id);
  }
  @Post('drafts/:id/confirm') confirm(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConfirmAiDraftDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.confirmDraft(id, dto, user.id);
  }
  @Post('drafts/:id/reject') reject(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.rejectDraft(id, user.id);
  }
}
@Processor(AI_QUEUE)
export class AiWorkspaceProcessor implements OnModuleInit {
  constructor(
    private readonly service: AiWorkspaceService,
    @InjectQueue(AI_QUEUE) private readonly queue: Queue,
  ) {}
  async onModuleInit() {
    await this.queue.add(
      'recover',
      {},
      { jobId: 'ai-recover', repeat: { every: 60000 }, removeOnComplete: true, removeOnFail: 20 },
    );
    await this.service.recover();
  }
  @Process({ name: 'run', concurrency: 2 }) async run(job: Job<{ id: string }>) {
    await this.service.execute(job.data.id);
  }
  @Process('recover') async recover() {
    await this.service.recover();
  }
}
