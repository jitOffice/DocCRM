import { Injectable } from '@nestjs/common';
import type { DependencyCheck, HealthReport, LivenessReport } from '@doccrm/shared';
import { DataSource } from 'typeorm';
import { SERVICE_NAME, SERVICE_VERSION } from '../common/constants';
import { withTimeout } from '../common/utils/with-timeout';
import { GraphService } from '../graph/graph.module';
import { QueueService } from '../queue/queue.module';
import { RedisService } from '../redis/redis.module';

export interface ReadinessResult {
  report: HealthReport;
  ready: boolean;
}

@Injectable()
export class HealthService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly redisService: RedisService,
    private readonly graphService: GraphService,
    private readonly queueService: QueueService,
  ) {}

  liveness(): LivenessReport {
    return {
      status: 'ok',
      service: SERVICE_NAME,
      version: SERVICE_VERSION,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Number(process.uptime().toFixed(2)),
    };
  }

  async readiness(): Promise<ReadinessResult> {
    const [mysql, redis] = await Promise.all([this.checkMysql(), this.redisService.getStatus()]);
    const dependencies = { mysql, redis };
    const ready = mysql.status === 'up' && redis.status === 'up';

    return {
      ready,
      report: {
        status: ready ? 'ok' : 'degraded',
        service: SERVICE_NAME,
        version: SERVICE_VERSION,
        timestamp: new Date().toISOString(),
        uptimeSeconds: Number(process.uptime().toFixed(2)),
        dependencies,
      },
    };
  }

  async dependencies(): Promise<HealthReport> {
    const [mysql, redis, falkordb, queue] = await Promise.all([
      this.checkMysql(),
      this.redisService.getStatus(),
      this.graphService.getStatus(),
      this.queueService.getStatus(),
    ]);

    const checks: Record<string, DependencyCheck> = {
      mysql,
      redis,
      falkordb,
      queue: {
        status: queue.status,
        latencyMs: queue.latencyMs,
        ...(queue.reason ? { reason: queue.reason } : {}),
      },
    };
    const healthy = Object.values(checks).every((check) => check.status === 'up');

    return {
      status: healthy ? 'ok' : 'degraded',
      service: SERVICE_NAME,
      version: SERVICE_VERSION,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Number(process.uptime().toFixed(2)),
      dependencies: checks,
    };
  }

  private async checkMysql(): Promise<DependencyCheck> {
    const startedAt = process.hrtime.bigint();

    try {
      await withTimeout(this.dataSource.query('SELECT 1'), 2000, 'MySQL health check timed out');
      const latencyMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;

      return {
        status: 'up',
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
}
