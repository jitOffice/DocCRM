import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AuditService } from '../logging/audit.service';
import { IS_PUBLIC_KEY } from '../common/decorators/public.decorator';
import { PermissionService } from './permission.service';
import { REQUIRED_PERMISSIONS_KEY } from './permission.decorator';

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly permissionService: PermissionService,
    private readonly auditService: AuditService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const required = this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!required || required.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const user = request.authUser;

    if (!user) {
      throw new UnauthorizedException('请先登录');
    }

    const allowed = await this.permissionService.hasAllPermissions(user.id, required);

    if (!allowed) {
      await this.auditService.record({
        action: 'authz.denied',
        userId: user.id,
        resourceType: 'permission',
        resourceId: required.join(','),
        result: 'FAILURE',
        ip: request.ip || request.socket.remoteAddress || null,
        userAgent: request.get('user-agent') ?? null,
        summary: `缺少权限：${required.join(', ')}`,
        metadata: {
          required,
          method: request.method,
          path: request.originalUrl,
        },
      });

      throw new ForbiddenException('没有访问该资源的权限');
    }

    return true;
  }
}
