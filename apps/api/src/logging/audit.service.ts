import { Inject, Injectable, type LoggerService } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { AuditResult } from '@doccrm/shared';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import { Repository, type EntityManager } from 'typeorm';
import { TraceContextService } from '../common/utils/trace-context.service';
import { OperationLogEntity } from '../database/entities/operation-log.entity';

export interface AuditEvent {
  action: string;
  userId?: string | null;
  resourceType?: string | null;
  resourceId?: string | null;
  result?: AuditResult;
  summary?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown> | null;
}

@Injectable()
export class AuditService {
  constructor(
    @InjectRepository(OperationLogEntity)
    private readonly repository: Repository<OperationLogEntity>,
    @Inject(WINSTON_MODULE_NEST_PROVIDER)
    private readonly logger: LoggerService,
    private readonly traceContext: TraceContextService,
  ) {}

  async record(event: AuditEvent, manager?: EntityManager): Promise<void> {
    try {
      await (manager?.getRepository(OperationLogEntity) ?? this.repository).insert({
        userId: event.userId ?? null,
        action: event.action,
        resourceType: event.resourceType ?? null,
        resourceId: event.resourceId ?? null,
        result: event.result ?? 'SUCCESS',
        summary: event.summary ? event.summary.slice(0, 500) : null,
        ip: event.ip ?? null,
        userAgent: event.userAgent ? event.userAgent.slice(0, 512) : null,
        traceId: this.traceContext.getTraceId(),
        metadata: (event.metadata ?? null) as any,
      });
    } catch (error) {
      // Approval must roll back if its audit cannot be persisted.
      if (manager) throw error;
      this.logger.warn(
        {
          message: 'Failed to persist audit event',
          action: event.action,
          errorType: error instanceof Error ? error.name : 'UnknownError',
        },
        'AuditService',
      );
    }
  }
}
