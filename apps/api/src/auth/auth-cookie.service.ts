import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Response } from 'express';

@Injectable()
export class AuthCookieService {
  readonly name: string;
  private readonly options: CookieOptions;
  private readonly maxAgeMs: number;

  constructor(configService: ConfigService) {
    this.name = configService.get<string>('auth.cookieName', 'doccrm_refresh');
    const prefix = configService.get<string>('app.prefix', 'api/v1').replace(/^\/+|\/+$/g, '');
    const domain = configService.get<string>('auth.cookieDomain', '');
    this.maxAgeMs = configService.get<number>('auth.refreshTtlSeconds', 604800) * 1000;

    this.options = {
      httpOnly: true,
      secure: configService.get<boolean>('auth.cookieSecure', false),
      sameSite: configService.get<'lax' | 'strict' | 'none'>('auth.cookieSameSite', 'lax'),
      path: `/${prefix}/auth`,
      ...(domain ? { domain } : {}),
    };
  }

  set(response: Response, refreshToken: string): void {
    response.cookie(this.name, refreshToken, {
      ...this.options,
      maxAge: this.maxAgeMs,
    });
  }

  clear(response: Response): void {
    response.clearCookie(this.name, this.options);
  }
}
