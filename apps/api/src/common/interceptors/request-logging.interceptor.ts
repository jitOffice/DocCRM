import {
  type CallHandler,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { WINSTON_MODULE_PROVIDER } from 'nest-winston';
import type { Logger as WinstonLogger } from 'winston';
import { catchError, tap, throwError, type Observable } from 'rxjs';
import { TraceContextService } from '../utils/trace-context.service';

@Injectable()
export class RequestLoggingInterceptor implements NestInterceptor {
  constructor(
    @Inject(WINSTON_MODULE_PROVIDER)
    private readonly logger: WinstonLogger,
    private readonly traceContext: TraceContextService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const startedAt = process.hrtime.bigint();

    const writeLog = (error?: unknown): void => {
      const statusCode = error ? this.resolveStatus(error) : response.statusCode;
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      const payload = {
        traceId: request.traceId ?? this.traceContext.getTraceId() ?? '',
        method: request.method,
        path: request.originalUrl,
        statusCode,
        durationMs: Number(durationMs.toFixed(2)),
        userId: request.authUser?.id,
        errorType: error instanceof Error ? error.name : undefined,
      };

      if (statusCode >= 500) {
        this.logger.error('HTTP request failed', payload);
      } else if (statusCode >= 400) {
        this.logger.warn('HTTP request completed with client error', payload);
      } else {
        this.logger.info('HTTP request completed', payload);
      }
    };

    return next.handle().pipe(
      tap(() => writeLog()),
      catchError((error: unknown) => {
        writeLog(error);
        return throwError(() => error);
      }),
    );
  }

  private resolveStatus(error: unknown): number {
    if (error instanceof HttpException) {
      return error.getStatus();
    }

    return HttpStatus.INTERNAL_SERVER_ERROR;
  }
}
