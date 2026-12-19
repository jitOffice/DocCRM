import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    // Configure bounded, route-specific JSON parsers in app.setup.ts. The
    // snapshot endpoint carries a serialized editor document and must not be
    // rejected by Express's default 100 KB parser before reaching its DTO guard.
    bodyParser: false,
  });

  const logger = app.get(WINSTON_MODULE_NEST_PROVIDER);
  app.useLogger(logger);
  configureApp(app);
  app.enableShutdownHooks();

  const configService = app.get(ConfigService);
  const port = configService.get<number>('app.port', 3000);
  const prefix = configService.get<string>('app.prefix', 'api/v1');

  await app.listen(port, '0.0.0.0');

  logger.log(`DocCRM API listening at http://localhost:${port}/${prefix}`, 'Bootstrap');
  logger.log(`Swagger UI: http://localhost:${port}/api/docs`, 'Bootstrap');
  logger.log(`OpenAPI JSON: http://localhost:${port}/api-json`, 'Bootstrap');
}

bootstrap().catch((error: unknown) => {
  // Bootstrap failures must be visible even before the application logger exists.
  console.error('DocCRM API bootstrap failed', error);
  process.exitCode = 1;
});
