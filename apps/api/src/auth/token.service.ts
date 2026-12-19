import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { AuthUser } from '@doccrm/shared';
import { ACCESS_TOKEN_TYPE } from '../common/constants';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  name: string;
  ver: number;
  type: typeof ACCESS_TOKEN_TYPE;
  jti: string;
  iat: number;
  exp: number;
}

export interface IssuedAccessToken {
  token: string;
  tokenId: string;
  expiresIn: number;
  expiresAt: Date;
}

@Injectable()
export class TokenService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
  ) {}

  async issueAccessToken(user: AuthUser, authVersion: number): Promise<IssuedAccessToken> {
    const tokenId = randomUUID();
    const expiresIn = this.config.get<number>('auth.accessTtlSeconds', 900);

    const token = await this.jwtService.signAsync(
      {
        sub: user.id,
        email: user.email,
        name: user.displayName,
        ver: authVersion,
        type: ACCESS_TOKEN_TYPE,
      },
      { jwtid: tokenId, expiresIn },
    );

    return {
      token,
      tokenId,
      expiresIn,
      expiresAt: new Date(Date.now() + expiresIn * 1000),
    };
  }

  async verifyAccessToken(token: string): Promise<AccessTokenPayload> {
    const payload = await this.jwtService.verifyAsync<AccessTokenPayload>(token);

    if (
      payload.type !== ACCESS_TOKEN_TYPE ||
      !payload.sub ||
      !payload.jti ||
      typeof payload.ver !== 'number'
    ) {
      throw new Error('Invalid access token payload');
    }

    return payload;
  }

  generateRefreshToken(): string {
    return randomBytes(48).toString('base64url');
  }

  hashRefreshToken(token: string): string {
    const pepper = this.config.getOrThrow<string>('auth.refreshPepper');

    return createHmac('sha256', pepper).update(token).digest('hex');
  }
}
