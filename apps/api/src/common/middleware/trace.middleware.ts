import { randomUUID } from 'node:crypto';
import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { TRACE_ID_HEADER } from '../constants';
import { TraceContextService } from '../utils/trace-context.service';

const SAFE_TRACE_ID = /^[A-Za-z0-9._-]{8,64}$/;

@Injectable()
export class TraceMiddleware implements NestMiddleware {
  constructor(private readonly traceContext: TraceContextService) {}

  use(request: Request, response: Response, next: NextFunction): void {
    const incoming = request.headers[TRACE_ID_HEADER];
    const candidate = Array.isArray(incoming) ? incoming[0] : incoming;
    const traceId =
      typeof candidate === 'string' && SAFE_TRACE_ID.test(candidate) ? candidate : randomUUID();

    request.traceId = traceId;
    response.setHeader(TRACE_ID_HEADER, traceId);

    this.traceContext.run(traceId, () => next());
  }
}
