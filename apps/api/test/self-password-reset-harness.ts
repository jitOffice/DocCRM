import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AppDataSource } from '../src/database/data-source';
import { configuration } from '../src/config/configuration';
import { CommonModule } from '../src/common/common.module';
import { LoggingModule } from '../src/logging/logging.module';
import { AuthModule } from '../src/auth/auth.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { ResponseInterceptor } from '../src/common/interceptors/response.interceptor';
import { configureApp } from '../src/app.setup';
import { JitwordSessionService } from '../src/jitword/jitword-session.service';
import { JitwordClient } from '../src/jitword/jitword.client';
import { RbacSeedService } from '../src/rbac/rbac-seed.service';
import { QueueService } from '../src/queue/queue.module';
import { SMTP_TRANSPORT } from '../src/auth/email-verification.service';
class ScopedSessions extends JitwordSessionService {
  override async onModuleInit() {}
}
class ScopedSeeds extends RbacSeedService {
  override async onApplicationBootstrap() {}
}

export async function resetHarness(
  sendMail?: (mail: {
    to: string;
    text: string;
    html: string;
    subject: string;
  }) => Promise<unknown>,
): Promise<{ app: INestApplication; db: DataSource }> {
  if (process.env.DB_DATABASE !== 'doccrm_test' || process.env.REDIS_DB !== '1')
    throw new Error('Isolated test resources required');
  const builder = Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, load: [configuration] }),
      TypeOrmModule.forRoot({
        ...AppDataSource.options,
        subscribers: [],
        synchronize: false,
        migrationsRun: false,
        logging: false,
      }),
      CommonModule,
      LoggingModule,
      AuthModule,
    ],
    providers: [
      { provide: APP_FILTER, useClass: AllExceptionsFilter },
      { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
    ],
  })
    .overrideProvider(RbacSeedService)
    .useFactory({ factory: (db: DataSource) => new ScopedSeeds(db), inject: [DataSource] })
    .overrideProvider(JitwordSessionService)
    .useFactory({
      factory: (db: DataSource, client: JitwordClient, queue: QueueService) =>
        new ScopedSessions(db, client, queue),
      inject: [DataSource, JitwordClient, QueueService],
    });
  if (sendMail) builder.overrideProvider(SMTP_TRANSPORT).useValue({ sendMail });
  const module = await builder.compile();
  const app = module.createNestApplication({ logger: false });
  configureApp(app);
  const db = app.get(DataSource);
  await db.runMigrations();
  await app.init();
  return { app, db };
}
