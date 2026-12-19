import {
  Global,
  Inject,
  Injectable,
  type LoggerService,
  Module,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import Redis from 'ioredis';
import { withTimeout } from '../common/utils/with-timeout';

export const FALKOR_CLIENT = Symbol('FALKOR_CLIENT');

export interface GraphStatusResult {
  status: 'up' | 'down';
  latencyMs: number | null;
  reason?: string;
}

@Injectable()
export class GraphService implements OnModuleInit, OnModuleDestroy {
  private readonly graphName: string;

  constructor(
    @Inject(FALKOR_CLIENT)
    private readonly client: Redis,
    @Inject(WINSTON_MODULE_NEST_PROVIDER)
    private readonly logger: LoggerService,
    private readonly config: ConfigService,
  ) {
    this.graphName = this.config.get<string>('falkor.graph', 'doccrm');
  }

  async onModuleInit(): Promise<void> {
    this.client.on('error', (error: Error) => {
      this.logger.warn(
        { message: 'FalkorDB client error', errorType: error.name, errorMessage: error.message },
        'GraphService',
      );
    });

    try {
      await this.client.connect();
    } catch (error) {
      this.logger.error(
        {
          message: 'FalkorDB initial connection failed',
          errorType: error instanceof Error ? error.name : 'UnknownError',
        },
        undefined,
        'GraphService',
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
  }

  async execute<T = unknown>(cypher: string): Promise<T> {
    return this.client.call('GRAPH.QUERY', this.graphName, cypher) as Promise<T>;
  }

  async verifyBasicQuery(): Promise<{ latencyMs: number; rows: unknown }> {
    const startedAt = process.hrtime.bigint();
    const rows = await withTimeout(
      this.execute('RETURN 1 AS one'),
      3000,
      'FalkorDB query timed out',
    );
    const latencyMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;

    return { latencyMs: Number(latencyMs.toFixed(2)), rows };
  }

  async getStatus(): Promise<GraphStatusResult> {
    const startedAt = process.hrtime.bigint();

    try {
      const pingResult = await withTimeout(
        this.client.ping(),
        2000,
        'FalkorDB health check timed out',
      );
      const latencyMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;

      return {
        status: pingResult === 'PONG' ? 'up' : 'down',
        latencyMs: Number(latencyMs.toFixed(2)),
      };
    } catch (error) {
      return {
        status: 'down',
        latencyMs: null,
        reason: error instanceof Error ? error.name : 'UnknownError',
      };
    }
  }

  getGraphName(): string {
    return this.graphName;
  }
}

@Global()
@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: FALKOR_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService): Redis =>
        new Redis({
          host: config.getOrThrow<string>('falkor.host'),
          port: config.getOrThrow<number>('falkor.port'),
          password: config.getOrThrow<string>('falkor.password'),
          lazyConnect: true,
          maxRetriesPerRequest: 1,
          enableOfflineQueue: false,
          retryStrategy: (times: number) => Math.min(times * 500, 5000),
          connectionName: 'doccrm-falkordb',
        }),
    },
    GraphService,
  ],
  exports: [GraphService],
})
export class GraphModule {}
