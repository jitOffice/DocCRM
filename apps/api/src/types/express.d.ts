import type { AuthUser } from '@doccrm/shared';

declare global {
  namespace Express {
    interface Request {
      traceId?: string;
      authUser?: AuthUser;
      accessTokenId?: string;
      accessTokenExpiresAt?: number;
    }
  }
}

export {};
