import { Controller, Get, Module } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Process, Processor } from '@nestjs/bull';
import type { Job } from 'bull';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OperationLogEntity } from '../database/entities/operation-log.entity';
import { QueueModule, JITWORD_QUEUE } from '../queue/queue.module';
import { readJitwordConfiguration } from '../config/jitword.config';
import { JITWORD_CONFIG, JITWORD_HTTP, JitwordClient } from './jitword.client';
import { JitwordSessionEntity } from './jitword-session.entity';
import { JitwordSessionService } from './jitword-session.service';

@ApiTags('jitword')
@ApiBearerAuth()
@Controller('jitword')
class JitwordController {
  constructor(private readonly sessions: JitwordSessionService) {}

  @Get('status')
  status() {
    return this.sessions.status();
  }
}

@Processor(JITWORD_QUEUE)
class JitwordRevokeProcessor {
  constructor(private readonly sessions: JitwordSessionService) {}

  @Process('revoke-session')
  async revoke(job: Job<{ sessionId: string }>): Promise<void> {
    await this.sessions.processRevoke(job.data.sessionId);
  }

  @Process('expire-session')
  async expire(job: Job<{ sessionId: string }>): Promise<void> {
    await this.sessions.processExpiry(job.data.sessionId);
  }
}

@Module({
  imports: [
    QueueModule,
    TypeOrmModule.forFeature([JitwordSessionEntity, OperationLogEntity]),
  ],
  providers: [
    { provide: JITWORD_CONFIG, useFactory: () => readJitwordConfiguration(process.env) },
    { provide: JITWORD_HTTP, useValue: fetch },
    JitwordClient,
    JitwordSessionService,
    JitwordRevokeProcessor,
  ],
  controllers: [JitwordController],
  exports: [JitwordClient, JitwordSessionService],
})
export class JitwordModule {}
