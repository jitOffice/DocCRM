import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ApiErrorCode, type ApiErrorResponse } from '@doccrm/shared';
import type { Request, Response } from 'express';
import { WINSTON_MODULE_PROVIDER } from 'nest-winston';
import type { Logger as WinstonLogger } from 'winston';
import { TraceContextService } from '../utils/trace-context.service';

@Catch()
@Injectable()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(
    @Inject(WINSTON_MODULE_PROVIDER)
    private readonly logger: WinstonLogger,
    private readonly traceContext: TraceContextService,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') {
      return;
    }

    const context = host.switchToHttp();
    const request = context.getRequest<Request>();
    const response = context.getResponse<Response>();
    const traceId = request.traceId ?? this.traceContext.getTraceId() ?? randomUUID();

    if (!request.traceId) {
      request.traceId = traceId;
    }
    if (!response.headersSent) {
      response.setHeader('x-trace-id', traceId);
    }

    const isHttpException = exception instanceof HttpException;
    const status = isHttpException
      ? exception.getStatus()
      : this.isPayloadTooLarge(exception)
        ? HttpStatus.PAYLOAD_TOO_LARGE
        : HttpStatus.INTERNAL_SERVER_ERROR;
    const errorType = exception instanceof Error ? exception.name : 'UnknownError';
    const message = this.resolveMessage(exception, status);

    const logPayload = {
      traceId,
      errorType,
      statusCode: status,
      method: request.method,
      path: request.originalUrl,
      userId: request.authUser?.id,
      errorMessage: exception instanceof Error ? exception.message : String(exception),
      stack: exception instanceof Error ? exception.stack : undefined,
    };

    if (status >= 500) {
      this.logger.error('Request failed with internal error', logPayload);
    } else {
      this.logger.warn('Request failed', logPayload);
    }

    if (response.headersSent) {
      return;
    }

    const body: ApiErrorResponse = {
      code: this.codeForStatus(status),
      message,
      data: null,
      traceId,
    };

    response.status(status).json(body);
  }

  private isPayloadTooLarge(exception: unknown): boolean {
    if (!exception || typeof exception !== 'object') return false;
    const candidate = exception as { type?: unknown; status?: unknown; statusCode?: unknown };
    return (
      candidate.type === 'entity.too.large' ||
      candidate.status === HttpStatus.PAYLOAD_TOO_LARGE ||
      candidate.statusCode === HttpStatus.PAYLOAD_TOO_LARGE
    );
  }

  private resolveMessage(exception: unknown, status: number): string {
    if (status === HttpStatus.PAYLOAD_TOO_LARGE) {
      return '请求内容过大，请精简内容后重试';
    }
    if (status >= 500) {
      // Only explicit, non-technical, user-safe messages may cross the 5xx boundary.
      const safeMessages = new Set([
        '在线文档服务暂时不可用，请稍后重试。',
        '在线文档服务授权配置已失效，请联系管理员。',
        '正文导出未完成，请稍后重新核验保存状态',
        '协同文档服务凭据尚未配置',
        '协同文档授权当前未启用',
        '协同文档授权尚未完成安全配置，暂不能打开编辑器',
        '协同文档会话数据库尚未迁移，请先完成数据库更新',
        '协同文档授权响应不完整或与申请权限不一致，已拒绝访问',
        '协同文档已创建但附件关联未完成，请联系管理员核对，避免重复创建',
        '邮箱验证码服务尚未配置，请联系管理员',
        '验证码发送失败，请检查邮箱服务配置后重试',
        '邮箱验证码服务暂不可用，请稍后重试',
        '邮箱验证暂不可用，请稍后重试',
        '密码重置未完成，请稍后重试',
        '密码已更新，文档会话撤销正在处理中，请稍后重试',
      ]);
      return exception instanceof HttpException && safeMessages.has(exception.message)
        ? exception.message
        : '服务器内部错误，请稍后重试';
    }

    if (!(exception instanceof HttpException)) {
      return '请求处理失败';
    }

    const payload = exception.getResponse();
    let message: string | null = null;

    if (typeof payload === 'string') {
      message = payload;
    } else if (payload && typeof payload === 'object' && 'message' in payload) {
      const value = (payload as { message?: string | string[] }).message;

      if (Array.isArray(value)) {
        message = value.join('; ');
      } else if (typeof value === 'string' && value.length > 0) {
        message = value;
      }
    }

    if (!message) {
      message = exception.message;
    }

    if (
      status === HttpStatus.NOT_FOUND &&
      /^Cannot (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) /i.test(message)
    ) {
      return '请求的资源不存在';
    }

    if (
      status === HttpStatus.BAD_REQUEST &&
      /(JSON at position|Expected property name|Unexpected token|Unexpected end of JSON)/i.test(
        message,
      )
    ) {
      return '请求体必须是有效的 JSON';
    }

    return message;
  }

  private codeForStatus(status: number): number {
    switch (status) {
      case HttpStatus.BAD_REQUEST:
        return ApiErrorCode.VALIDATION_FAILED;
      case HttpStatus.UNAUTHORIZED:
        return ApiErrorCode.UNAUTHORIZED;
      case HttpStatus.FORBIDDEN:
        return ApiErrorCode.FORBIDDEN;
      case HttpStatus.NOT_FOUND:
        return ApiErrorCode.NOT_FOUND;
      case HttpStatus.CONFLICT:
        return ApiErrorCode.CONFLICT;
      case HttpStatus.UNPROCESSABLE_ENTITY:
        return ApiErrorCode.UNPROCESSABLE;
      case HttpStatus.TOO_MANY_REQUESTS:
        return ApiErrorCode.RATE_LIMITED;
      case HttpStatus.SERVICE_UNAVAILABLE:
        return ApiErrorCode.SERVICE_UNAVAILABLE;
      default:
        return status >= 500 ? ApiErrorCode.INTERNAL_ERROR : status * 100;
    }
  }
}
