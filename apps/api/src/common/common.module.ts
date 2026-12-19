import { Global, Module } from '@nestjs/common';
import { TraceContextService } from './utils/trace-context.service';
import { TraceMiddleware } from './middleware/trace.middleware';

@Global()
@Module({
  providers: [TraceContextService, TraceMiddleware],
  exports: [TraceContextService, TraceMiddleware],
})
export class CommonModule {}
