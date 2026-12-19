import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { firstValueFrom, of } from 'rxjs';
import { ResponseInterceptor } from './response.interceptor';
import { TraceContextService } from '../utils/trace-context.service';

function createContext(traceId: string): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ traceId }),
      getResponse: () => ({}),
    }),
  } as unknown as ExecutionContext;
}

describe('ResponseInterceptor', () => {
  it('wraps controller data in the unified response envelope', async () => {
    const interceptor = new ResponseInterceptor<{ value: number }>(new TraceContextService());
    const handler: CallHandler = { handle: () => of({ value: 42 }) };

    const result = await firstValueFrom(interceptor.intercept(createContext('trace-1'), handler));

    expect(result).toEqual({
      code: 0,
      message: 'success',
      data: { value: 42 },
      traceId: 'trace-1',
    });
  });

  it('returns an empty object when the controller returns undefined', async () => {
    const interceptor = new ResponseInterceptor<void>(new TraceContextService());
    const handler: CallHandler = { handle: () => of(undefined) };

    const result = await firstValueFrom(interceptor.intercept(createContext('trace-2'), handler));

    expect(result.data).toEqual({});
    expect(result.traceId).toBe('trace-2');
  });
});
