import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { Global, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WinstonModule, type WinstonModuleOptions } from 'nest-winston';
import { format, transports } from 'winston';
import { OperationLogEntity } from '../database/entities/operation-log.entity';
import { redactSensitiveData } from '../common/utils/redact';
import { AuditService } from './audit.service';

function createWinstonOptions(config: ConfigService): WinstonModuleOptions {
  const logDir = resolve(process.cwd(), config.get<string>('log.dir', 'logs'));
  const isDevelopment = config.get<string>('app.env') !== 'production';

  try {
    mkdirSync(logDir, { recursive: true });
  } catch {
    // The console transport remains available even when the log directory is not writable.
  }

  const redact = format((info) => redactSensitiveData(info) as typeof info);

  const developmentFormat = format.combine(
    format.colorize(),
    format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss.SSS' }),
    format.printf((info) => {
      const { timestamp, level, message, context, ...meta } = info;
      const contextLabel = typeof context === 'string' ? ` [${context}]` : '';
      const messageText = typeof message === 'object' ? JSON.stringify(message) : message;
      const metaKeys = Object.keys(meta).filter((key) => key !== 'splat');
      const metaText = metaKeys.length > 0 ? ` ${JSON.stringify(meta)}` : '';
      return `${timestamp as string} ${level}${contextLabel} ${String(messageText)}${metaText}`;
    }),
  );

  const productionFormat = format.combine(
    format.timestamp(),
    format.errors({ stack: true }),
    format.json(),
  );

  return {
    level: config.get<string>('log.level', 'info'),
    exitOnError: false,
    format: format.combine(redact(), isDevelopment ? developmentFormat : productionFormat),
    transports: [
      new transports.Console(),
      new transports.File({
        filename: resolve(logDir, 'api.log'),
        maxsize: 10 * 1024 * 1024,
        maxFiles: 5,
        tailable: true,
        format: format.combine(
          redact(),
          format.timestamp(),
          format.errors({ stack: true }),
          format.json(),
        ),
      }),
    ],
  };
}

@Global()
@Module({
  imports: [
    ConfigModule,
    TypeOrmModule.forFeature([OperationLogEntity]),
    WinstonModule.forRootAsync({
      inject: [ConfigService],
      useFactory: createWinstonOptions,
    }),
  ],
  providers: [AuditService],
  exports: [WinstonModule, AuditService],
})
export class LoggingModule {}
