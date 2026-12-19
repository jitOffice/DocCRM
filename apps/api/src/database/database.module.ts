import { UtcTimestampsSubscriber } from './utc-timestamps.subscriber';
import { GraphOutboxSubscriber } from '../graph/graph-outbox.subscriber';
import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        type: 'mysql' as const,
        host: configService.getOrThrow<string>('database.host'),
        port: configService.getOrThrow<number>('database.port'),
        username: configService.getOrThrow<string>('database.username'),
        password: configService.getOrThrow<string>('database.password'),
        database: configService.getOrThrow<string>('database.database'),
        autoLoadEntities: true,
        subscribers: [UtcTimestampsSubscriber,GraphOutboxSubscriber],
        synchronize: false,
        migrationsRun: false,
        migrations: [join(__dirname, 'migrations/*{.ts,.js}')],
        logging: configService.get<boolean>('database.logging', false),
        timezone: 'Z',
        charset: 'utf8mb4',
        retryAttempts: 3,
        retryDelay: 2000,
        extra: {
          connectionLimit: configService.get<number>('database.connectionLimit', 10),
          charset: 'utf8mb4',
          waitForConnections: true,
          queueLimit: 0,
          enableKeepAlive: true,
          keepAliveInitialDelay: 0,
        },
      }),
    }),
  ],
})
export class DatabaseModule {}
