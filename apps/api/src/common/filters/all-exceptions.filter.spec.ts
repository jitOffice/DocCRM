import { BadRequestException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import { ApiErrorCode } from '@doccrm/shared';
import type { Logger as WinstonLogger } from 'winston';
import { AllExceptionsFilter } from './all-exceptions.filter';
import { TraceContextService } from '../utils/trace-context.service';

function createHost(traceId: string) {
  const json = jest.fn();
  const setHeader = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  const response = { status, json, setHeader, headersSent: false };
  const request = {
    traceId,
    method: 'GET',
    originalUrl: '/api/v1/auth/me',
    authUser: undefined,
  };

  const host = {
    getType: () => 'http',
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ArgumentsHost;

  return { host, status, json };
}

function createLogger() {
  return {
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
  } as unknown as WinstonLogger;
}

describe('AllExceptionsFilter', () => {
  it('maps unauthorized exceptions to code 40100 without exposing internals', () => {
    const { host, status, json } = createHost('trace-auth');
    const filter = new AllExceptionsFilter(createLogger(), new TraceContextService());

    filter.catch(new UnauthorizedException('请先登录'), host);

    expect(status).toHaveBeenCalledWith(401);
    expect(json).toHaveBeenCalledWith({
      code: ApiErrorCode.UNAUTHORIZED,
      message: '请先登录',
      data: null,
      traceId: 'trace-auth',
    });
  });

  it('joins validation messages supplied by the validation pipe', () => {
    const { host, json } = createHost('trace-validation');
    const filter = new AllExceptionsFilter(createLogger(), new TraceContextService());

    filter.catch(new BadRequestException({ message: ['邮箱无效', '密码过短'] }), host);

    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: ApiErrorCode.VALIDATION_FAILED,
        message: '邮箱无效; 密码过短',
        data: null,
      }),
    );
  });

  it('hides unknown internal errors behind a generic message', () => {
    const { host, status, json } = createHost('trace-unknown');
    const filter = new AllExceptionsFilter(createLogger(), new TraceContextService());

    filter.catch(new Error('SELECT * FROM sys_user failed: access denied'), host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      code: ApiErrorCode.INTERNAL_ERROR,
      message: '服务器内部错误，请稍后重试',
      data: null,
      traceId: 'trace-unknown',
    });
  });

  it('maps framework 404 messages to a safe Chinese message', () => {
    const { host, json } = createHost('trace-404');
    const filter = new AllExceptionsFilter(createLogger(), new TraceContextService());

    filter.catch(new NotFoundException('Cannot GET /api/v1/nope'), host);

    expect(json).toHaveBeenCalledWith({
      code: ApiErrorCode.NOT_FOUND,
      message: '请求的资源不存在',
      data: null,
      traceId: 'trace-404',
    });
  });

  it('maps oversized JSON parser errors to HTTP 413 without exposing parser internals', () => {
    const { host, status, json } = createHost('trace-too-large');
    const filter = new AllExceptionsFilter(createLogger(), new TraceContextService());
    const error = Object.assign(new Error('request entity too large'), {
      type: 'entity.too.large',
      status: 413,
      statusCode: 413,
    });

    filter.catch(error, host);

    expect(status).toHaveBeenCalledWith(413);
    expect(json).toHaveBeenCalledWith({
      code: 41300,
      message: '请求内容过大，请精简内容后重试',
      data: null,
      traceId: 'trace-too-large',
    });
  });

  it('maps malformed JSON parser errors to a safe message', () => {
    const { host, json } = createHost('trace-json');
    const filter = new AllExceptionsFilter(createLogger(), new TraceContextService());

    filter.catch(
      new BadRequestException("Expected property name or '}' in JSON at position 1"),
      host,
    );

    expect(json).toHaveBeenCalledWith({
      code: ApiErrorCode.VALIDATION_FAILED,
      message: '请求体必须是有效的 JSON',
      data: null,
      traceId: 'trace-json',
    });
  });
});
