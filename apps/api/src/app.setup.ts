import { type INestApplication, RequestMethod, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { randomUUID } from 'node:crypto';
import { json, urlencoded, type NextFunction, type Request, type Response } from 'express';
import { TRACE_ID_HEADER } from './common/constants';
import { ApiErrorDto } from './common/dto/api-error.dto';
import { PageMetaDto, PaginationQueryDto } from './common/dto/pagination.dto';

export function configureApp(app: INestApplication): void {
  const configService = app.get(ConfigService);
  const prefix = configService.get<string>('app.prefix', 'api/v1');
  const corsOrigins = configService.get<string[]>('app.corsOrigins', ['http://localhost:5173']);

  // Keep the default API JSON limit small, but allow the snapshot save route
  // enough room for the serialized ProseMirror document (max 8 MB before the
  // outer JSON string escaping). This is intentionally route-scoped instead
  // of globally increasing every API endpoint's request-body allowance.
  const standardJsonParser = json({ limit: '100kb' });
  const snapshotJsonParser = json({ limit: '20mb' });
  const standardFormParser = urlencoded({ extended: true, limit: '100kb' });
  const normalizedPrefix = prefix.split('/').filter(Boolean).join('/');
  const snapshotRoutePrefix = `/${normalizedPrefix ? `${normalizedPrefix}/` : ''}documents/bindings/`;
  app.use((request: Request, response: Response, next: NextFunction) => {
    const relativePath = request.path.startsWith(snapshotRoutePrefix)
      ? request.path.slice(snapshotRoutePrefix.length)
      : '';
    const segments = relativePath.split('/').filter(Boolean);
    const isSnapshotSave =
      request.method === 'POST' &&
      segments.length === 3 &&
      segments[1] === 'snapshots' &&
      segments[2] === 'save';
    (isSnapshotSave ? snapshotJsonParser : standardJsonParser)(request, response, next);
  });
  app.use(standardFormParser);
  // Body-parser runs before Nest route handlers, so parser failures do not pass
  // through Nest's global exception filter. Normalize oversized-body errors here.
  app.use((error: unknown, request: Request, response: Response, next: NextFunction) => {
    const parserError = error && typeof error === 'object' ? (error as { type?: unknown }) : null;
    if (parserError?.type !== 'entity.too.large' || response.headersSent) {
      next(error);
      return;
    }
    const traceId = request.traceId ?? randomUUID();
    request.traceId = traceId;
    response.setHeader(TRACE_ID_HEADER, traceId);
    response.status(413).json({
      code: 41300,
      message: '请求内容过大，请精简内容后重试',
      data: null,
      traceId,
    });
  });

  app.use(cookieParser());
  app.use((_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  app.setGlobalPrefix(prefix, {
    exclude: [
      { path: 'health/live', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
      { path: 'health/dependencies', method: RequestMethod.GET },
    ],
  });
  app.enableCors({
    origin: corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', TRACE_ID_HEADER],
    exposedHeaders: [TRACE_ID_HEADER],
    maxAge: 86400,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      forbidUnknownValues: true,
      stopAtFirstError: false,
      validationError: { target: false, value: false },
    }),
  );

  const httpAdapter = app.getHttpAdapter().getInstance() as {
    disable?: (name: string) => void;
  };
  httpAdapter.disable?.('x-powered-by');

  if (configService.get<boolean>('app.swaggerEnabled', true)) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('DocCRM 智联客户平台 API')
      .setDescription(
        [
          'DocCRM CRM 核心业务、组织权限与集成状态 API。',
          '系统管理接口位于 /api/v1/admin/*，按 system:模块:操作 功能权限强制校验；数据范围由服务端统一计算。',
          '',
          '统一响应：{ code, message, data, traceId }，成功时 code=0。',
          '认证：登录后使用 Authorization: Bearer <accessToken>；Refresh Token 仅通过 HttpOnly Cookie 传递。',
          `健康检查：GET /health/live、GET /health/ready、GET /health/dependencies（不经过 /${prefix} 前缀）。`,
        ].join('\n'),
      )
      .setVersion('1.1.0')
      .addBearerAuth(
        {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: '输入登录接口返回的 accessToken',
        },
        'bearer',
      )
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig, {
      deepScanRoutes: true,
      extraModels: [ApiErrorDto, PaginationQueryDto, PageMetaDto],
    });

    SwaggerModule.setup('api/docs', app, document, {
      jsonDocumentUrl: 'api-json',
      customSiteTitle: 'DocCRM API Docs',
      swaggerOptions: {
        persistAuthorization: true,
        displayRequestDuration: true,
        tagsSorter: 'alpha',
        operationsSorter: 'alpha',
      },
    });
  }
}
