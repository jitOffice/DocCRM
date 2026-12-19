import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { ApiErrorCode, type ApiResponse } from '@doccrm/shared';
import type { Request } from 'express';
import { map, type Observable } from 'rxjs';
import { TraceContextService } from '../utils/trace-context.service';

@Injectable()
export class ResponseInterceptor<T> implements NestInterceptor<T, ApiResponse<T>> {
  constructor(private readonly traceContext: TraceContextService) {}

  intercept(context: ExecutionContext, next: CallHandler<T>): Observable<ApiResponse<T>> {
    const request = context.switchToHttp().getRequest<Request>();
    const traceId = request.traceId ?? this.traceContext.getTraceId() ?? '';

    return next.handle().pipe(
      map((data) => ({
        code: ApiErrorCode.OK,
        message: 'success',
        data: (data ?? {}) as T,
        traceId,
      })),
    );
  }
}
