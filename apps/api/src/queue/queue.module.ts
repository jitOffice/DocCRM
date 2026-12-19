import { Global, Inject, Injectable, type LoggerService, Module } from '@nestjs/common';
import { BullModule, InjectQueue } from '@nestjs/bull';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import type { Job, JobCounts, Queue } from 'bull';
import { Process, Processor } from '@nestjs/bull';
import { withTimeout } from '../common/utils/with-timeout';

export const SYSTEM_QUEUE = 'system';
export const JITWORD_QUEUE = 'jitword';

export interface QueueStatusResult {
  status: 'up' | 'down';
  latencyMs: number | null;
  counts?: JobCounts;
  reason?: string;
}

@Injectable()
export class QueueService {
  constructor(
    @InjectQueue(SYSTEM_QUEUE)
    private readonly systemQueue: Queue,
    @InjectQueue(JITWORD_QUEUE)
    private readonly jitwordQueue: Queue,
  ) {}

  async addNoopJob(payload: Record<string, unknown>): Promise<string> {
    const job = await this.systemQueue.add('noop', payload, {
      removeOnComplete: 100,
      removeOnFail: 500,
    });

    return String(job.id);
  }

  async addJitwordRevokeJob(sessionId: string, generation: number): Promise<string> {
    const job = await this.jitwordQueue.add(
      'revoke-session',
      { sessionId },
      {
        jobId: 'jitword-revoke-' + sessionId + '-' + generation,
        attempts: 10,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: 100,
        removeOnFail: 500,
      },
    );
    return String(job.id);
  }

  async addJitwordExpiryJob(sessionId: string, delayMs: number): Promise<string> {
    const job = await this.jitwordQueue.add(
      'expire-session',
      { sessionId },
      {
        jobId: 'jitword-expire-' + sessionId,
        delay: Math.max(0, Math.floor(delayMs)),
        attempts: 10,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: 100,
        removeOnFail: 500,
      },
    );
    return String(job.id);
  }

  async getStatus(): Promise<QueueStatusResult> {
    const startedAt = process.hrtime.bigint();

    try {
      const client = this.systemQueue.client;
      const pong = await withTimeout(client.ping(), 2000, 'Queue ping timed out');
      const counts = await this.systemQueue.getJobCounts();
      const latencyMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;

      return {
        status: pong === 'PONG' ? 'up' : 'down',
        latencyMs: Number(latencyMs.toFixed(2)),
        counts,
      };
    } catch (error) {
      return {
        status: 'down',
        latencyMs: null,
        reason: error instanceof Error ? error.name : 'UnknownError',
      };
    }
  }
}

@Processor(SYSTEM_QUEUE)
export class SystemQueueProcessor {
  constructor(
    @Inject(WINSTON_MODULE_NEST_PROVIDER)
    private readonly logger: LoggerService,
  ) {}

  @Process('noop')
  async handleNoop(job: Job<Record<string, unknown>>): Promise<{ ok: true; jobId: string }> {
    this.logger.log(
      { message: 'Processed system noop job', jobId: job.id, data: job.data },
      'SystemQueueProcessor',
    );

    return { ok: true, jobId: String(job.id) };
  }
}

@Global()
@Module({
  imports: [
    ConfigModule,
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        redis: {
          host: config.getOrThrow<string>('redis.host'),
          port: config.getOrThrow<number>('redis.port'),
          password: config.getOrThrow<string>('redis.password'),
          db: config.get<number>('redis.db', 0),
        },
        prefix: `${config.get<string>('redis.keyPrefix', 'doccrm:')}bull`,
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: 'fixed', delay: 5000 },
          removeOnComplete: 100,
          removeOnFail: 500,
        },
      }),
    }),
    BullModule.registerQueue({ name: SYSTEM_QUEUE }, { name: JITWORD_QUEUE }),
  ],
  providers: [QueueService, SystemQueueProcessor],
  exports: [QueueService],
})
export class QueueModule {}
