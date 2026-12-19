import type { Request } from 'express';
import type { AuthUser } from '@doccrm/shared';

export interface ActorContext {
  actorId: string;
  ip: string | null;
  userAgent: string | null;
}

export function buildActorContext(request: Request, user: AuthUser): ActorContext {
  return {
    actorId: user.id,
    ip: request.ip || request.socket.remoteAddress || null,
    userAgent: request.get('user-agent') ?? null,
  };
}
