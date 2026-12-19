import {
  Controller,
  Get,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  type OnModuleInit,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule, InjectQueue, Process, Processor } from '@nestjs/bull';
import type { Job, Queue } from 'bull';
import type { AuthUser } from '@doccrm/shared';
import { CrmModule } from '../crm/crm.module';
import { FinanceModule } from '../finance/finance.module';
import { DocumentsModule } from '../documents/documents.module';
import { RbacModule } from '../rbac/rbac.module';
import { OperationsModule } from '../operations/operations.module';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../rbac/permission.decorator';
import { KnowledgeGraphService, GRAPH_QUEUE } from './knowledge-graph.service';
import { GraphQueryDto, GraphSearchDto } from './knowledge-graph.dto';
import {
  GraphOutboxEntity,
  GraphProjectionLockEntity,
  GraphRebuildEntity,
} from './graph-outbox.entity';
@Controller('graph')
@ApiBearerAuth()
@ApiTags('knowledge graph')
class KnowledgeGraphController {
  constructor(private readonly service: KnowledgeGraphService) {}
  @Get('search') @RequirePermissions('graph:read') search(
    @Query() dto: GraphSearchDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.search(dto, user.id);
  }
  @Get('query') @RequirePermissions('graph:read') query(
    @Query() dto: GraphQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.query(dto, user.id);
  }
  @Get('status') @RequirePermissions('graph:manage') status() {
    return this.service.status();
  }
  @Get('consistency') @RequirePermissions('graph:manage') consistency() {
    return this.service.consistency();
  }
  @Post('events/:id/retry') @RequirePermissions('graph:manage') retry(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.retry(id, user.id);
  }
  @Post('rebuild') @RequirePermissions('graph:manage') rebuild(@CurrentUser() user: AuthUser) {
    return this.service.rebuild(user.id);
  }
  @Post('rebuild/:id/retry') @RequirePermissions('graph:manage') retryRebuild(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.retryRebuild(id, user.id);
  }
}
@Processor(GRAPH_QUEUE)
class GraphProjectionProcessor implements OnModuleInit {
  constructor(
    private readonly service: KnowledgeGraphService,
    @InjectQueue(GRAPH_QUEUE) private readonly queue: Queue,
  ) {}
  async onModuleInit() {
    await this.queue.add(
      'pump',
      {},
      { jobId: 'graph-pump', repeat: { every: 5000 }, removeOnComplete: true, removeOnFail: 20 },
    );
    await this.service.pump();
  }
  @Process({ name: 'sync', concurrency: 2 }) async sync(job: Job<{ id: string }>) {
    await this.service.process(job.data.id);
  }
  @Process('pump') async pump() {
    await this.service.pump();
  }
  @Process('rebuild') async rebuild(job: Job<{ id: string }>) {
    await this.service.processRebuild(job.data.id);
  }
}
@Module({
  imports: [
    TypeOrmModule.forFeature([GraphOutboxEntity, GraphProjectionLockEntity, GraphRebuildEntity]),
    BullModule.registerQueue({ name: GRAPH_QUEUE }),
    CrmModule,
    FinanceModule,
    OperationsModule,
    DocumentsModule,
    RbacModule,
  ],
  providers: [KnowledgeGraphService, GraphProjectionProcessor],
  controllers: [KnowledgeGraphController],
  exports: [KnowledgeGraphService],
})
export class KnowledgeGraphModule {}
