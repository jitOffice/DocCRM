import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { IS_PUBLIC_KEY } from '../common/decorators/public.decorator';
import { RedisService } from '../redis/redis.module';
import { UsersService } from '../users/users.service';
import { TokenService } from './token.service';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokenService: TokenService,
    private readonly usersService: UsersService,
    private readonly redisService: RedisService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const token = this.extractBearerToken(request);

    if (!token) {
      throw new UnauthorizedException('请先登录');
    }

    try {
      const payload = await this.tokenService.verifyAccessToken(token);

      if (await this.redisService.isAccessTokenDenied(payload.jti)) {
        throw new UnauthorizedException('登录状态已失效，请重新登录');
      }

      const user = await this.usersService.findActiveById(payload.sub);

      if (!user) {
        throw new UnauthorizedException('账号不可用，请联系管理员');
      }

      if (payload.ver !== user.authVersion) {
        throw new UnauthorizedException('登录状态已失效，请重新登录');
      }

      request.authUser = this.usersService.toAuthUser(user);
      request.accessTokenId = payload.jti;
      request.accessTokenExpiresAt = payload.exp;

      return true;
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }

      throw new UnauthorizedException('登录状态已失效，请重新登录');
    }
  }

  private extractBearerToken(request: Request): string | null {
    const header = request.headers.authorization;

    if (!header) {
      return null;
    }

    const [scheme, token] = header.split(' ');

    if (scheme?.toLowerCase() !== 'bearer' || !token) {
      return null;
    }

    return token;
  }
}
