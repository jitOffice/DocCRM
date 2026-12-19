import { CloseoutModule } from './lifecycle/closeout.module';
import { NotificationsModule } from './notifications/notifications.module';
import { ApprovalsModule } from './approvals/approvals.module';
import { FinanceModule } from './finance/finance.module';
import { JitwordModule } from './jitword/jitword.module';
import { MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { AuthModule } from './auth/auth.module';
import { CommonModule } from './common/common.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { RequestLoggingInterceptor } from './common/interceptors/request-logging.interceptor';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { TraceMiddleware } from './common/middleware/trace.middleware';
import { configuration } from './config/configuration';
import { validateEnvironment } from './config/env.validation';
import { getEnvFilePaths } from './config/load-env';
import { DatabaseModule } from './database/database.module';
import { GraphModule } from './graph/graph.module';
import { HealthModule } from './health/health.module';
import { LoggingModule } from './logging/logging.module';
import { QueueModule } from './queue/queue.module';
import { RedisModule } from './redis/redis.module';
import { RbacModule } from './rbac/rbac.module';
import { CrmModule } from './crm/crm.module';
import { DocumentsModule } from './documents/documents.module';
import { AiModule } from './ai/ai.module';
import { KnowledgeGraphModule } from './graph/knowledge-graph.module';
import { OperationsModule } from './operations/operations.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: getEnvFilePaths(),
      validate: validateEnvironment,
      load: [configuration],
      expandVariables: false,
    }),
    DatabaseModule,
    CommonModule,
    LoggingModule,
    RedisModule,
    GraphModule,
    QueueModule,
    UsersModule,
    AuthModule,
    RbacModule,
    HealthModule,
    CrmModule,
    FinanceModule,
    OperationsModule,
    CloseoutModule,
    JitwordModule,
    NotificationsModule,
    ApprovalsModule,
    DocumentsModule,
    AiModule,
    KnowledgeGraphModule,
  ],
  providers: [
    {
      provide: APP_FILTER,
      useClass: AllExceptionsFilter,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: RequestLoggingInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: ResponseInterceptor,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(TraceMiddleware).forRoutes('*');
  }
}
