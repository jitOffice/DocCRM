import { PasswordResetEntity } from '../database/entities/password-reset.entity';
import { PasswordResetService } from './password-reset.service';
import { PasswordResetController } from './password-reset.controller';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import * as nodemailer from 'nodemailer';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RefreshTokenEntity } from '../database/entities/refresh-token.entity';
import { RegistrationDeviceUseEntity } from '../database/entities/registration-device-use.entity';
import { LoggingModule } from '../logging/logging.module';
import { RedisModule } from '../redis/redis.module';
import { PermissionGuard } from '../rbac/permission.guard';
import { RbacModule } from '../rbac/rbac.module';
import { UsersModule } from '../users/users.module';
import { AuthCookieService } from './auth-cookie.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { EmailVerificationService, SMTP_TRANSPORT } from './email-verification.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { TokenService } from './token.service';
import { TrustedOriginGuard } from './trusted-origin.guard';

@Module({
  imports: [
    ConfigModule,
    LoggingModule,
    RedisModule,
    UsersModule,
    RbacModule,
    TypeOrmModule.forFeature([RefreshTokenEntity, RegistrationDeviceUseEntity, PasswordResetEntity]),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        secret: configService.getOrThrow<string>('auth.accessSecret'),
        signOptions: {
          expiresIn: configService.get<number>('auth.accessTtlSeconds', 900),
          issuer: configService.get<string>('auth.issuer', 'doccrm'),
          audience: configService.get<string>('auth.audience', 'doccrm-web'),
        },
      }),
    }),
  ],
  controllers: [AuthController, PasswordResetController],
  providers: [
    AuthService,
    PasswordResetService,
    EmailVerificationService,
    {
      provide: SMTP_TRANSPORT,
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const host = configService.get<string>('smtp.host', '');
        const user = configService.get<string>('smtp.email', '');
        const pass = configService.get<string>('smtp.token', '');
        if (!host || !user || !pass) return null;

        return nodemailer.createTransport({
          host,
          port: configService.get<number>('smtp.port', 465),
          secure: configService.get<boolean>('smtp.secure', true),
          auth: { user, pass },
          connectionTimeout: 10_000,
          greetingTimeout: 10_000,
          socketTimeout: 15_000,
          tls: { minVersion: 'TLSv1.2' },
        });
      },
    },
    AuthCookieService,
    TokenService,
    TrustedOriginGuard,
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PermissionGuard,
    },
  ],
  exports: [AuthService, TokenService],
})
export class AuthModule {}
