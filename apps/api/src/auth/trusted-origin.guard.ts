import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

@Injectable()
export class TrustedOriginGuard implements CanActivate {
  constructor(private readonly configService: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const origin = request.get('origin') ?? this.refererOrigin(request.get('referer'));
    const fetchSite = request.get('sec-fetch-site');

    if (!origin) {
      if (fetchSite === 'cross-site') {
        throw new ForbiddenException('请求来源不受信任');
      }

      return true;
    }

    const allowedOrigins = this.configService.get<string[]>('app.corsOrigins', []);

    if (!allowedOrigins.includes(origin)) {
      throw new ForbiddenException('请求来源不受信任');
    }

    return true;
  }

  private refererOrigin(referer: string | undefined): string | null {
    if (!referer) {
      return null;
    }

    try {
      return new URL(referer).origin;
    } catch {
      return 'invalid-origin';
    }
  }
}
