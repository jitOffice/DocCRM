import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AuthUser } from '@doccrm/shared';
import type { Request } from 'express';

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUser => {
    const request = context.switchToHttp().getRequest<Request>();
    return request.authUser as AuthUser;
  },
);
