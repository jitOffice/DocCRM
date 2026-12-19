import { LocalDocumentsService } from '../src/documents/local-documents.service';
import { TicketService } from '../src/operations/ticket.service';
import { DeliveryService } from '../src/operations/delivery.service';
import { SuccessPlanService } from '../src/operations/success-plan.service';
/** OFFLINE integration. Real Nest HTTP/JWT/controller/binding/session/adapter chain.
 * Repository, CRM/RBAC queries, Redis denylist, Bull and vendor transport are doubles.
 * NEVER import test-app/setup-env/AppModule here: those may mutate real infrastructure.
 */
import { ForbiddenException, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import type { AuthUser } from '@doccrm/shared';
import { configureApp } from '../src/app.setup';
import { JwtAuthGuard } from '../src/auth/jwt-auth.guard';
import { TokenService } from '../src/auth/token.service';
import { UsersService } from '../src/users/users.service';
import { RedisService } from '../src/redis/redis.module';
import { CrmService } from '../src/crm/crm.service';
import { FinanceService } from '../src/finance/finance.service';
import { PermissionService } from '../src/rbac/permission.service';
import { DataScopeService } from '../src/rbac/data-scope.service';
import { TraceContextService } from '../src/common/utils/trace-context.service';
import { ResponseInterceptor } from '../src/common/interceptors/response.interceptor';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { DocumentBindingsController } from '../src/documents/document-bindings.controller';
import { DocumentBindingsService } from '../src/documents/document-bindings.service';
import { BusinessDocumentBindingEntity } from '../src/documents/business-document-binding.entity';
import { JitwordSessionService } from '../src/jitword/jitword-session.service';
import { JitwordSessionEntity } from '../src/jitword/jitword-session.entity';
import { JITWORD_CONFIG, JITWORD_HTTP, JitwordClient } from '../src/jitword/jitword.client';
import { readJitwordConfiguration } from '../src/config/jitword.config';
import { BusinessDocumentBindingSourceEntity } from '../src/documents/business-document-binding-source.entity';
import { UserEntity } from '../src/database/entities/user.entity';
import { QueueService } from '../src/queue/queue.module';

function memoryRepository<T extends object>(rows: T[]) {
  const matches = (row: T, where: any): boolean =>
    Array.isArray(where)
      ? where.some((w) => matches(row, w))
      : Object.entries(where).every(([key, value]: [string, any]) => {
          const actual = (row as any)[key];
          if (value && typeof value === 'object' && '_type' in value)
            return value._type === 'in' ? value._value.includes(actual) : actual === null;
          return actual === value;
        });
  const copy = (row: T | undefined) => (row ? { ...row } : null);
  return {
    create: (input: Partial<T>) => ({ id: randomUUID(), ...input }),
    save: async (row: T) => {
      rows.push(row);
      return { ...row };
    },
    find: async ({ where }: any) => rows.filter((r) => matches(r, where)).map((r) => ({ ...r })),
    findOne: async ({ where }: any) => copy(rows.find((r) => matches(r, where))),
    findOneBy: async (where: any) => copy(rows.find((r) => matches(r, where))),
    findOneByOrFail: async (where: any) => {
      const row = copy(rows.find((r) => matches(r, where)));
      if (!row) throw Error('Offline fixture missing');
      return row;
    },
    update: async (where: any, values: Partial<T>) => {
      const found = rows.filter((r) => matches(r, where));
      found.forEach((r) => Object.assign(r, values));
      return { affected: found.length };
    },
  };
}

describe('M2 OFFLINE HTTP integration (no database, queue server or vendor connection)', () => {
  let app: INestApplication;
  let base: string;
  let tokens: Record<string, string>;
  const bindingId = randomUUID();
  const businessId = randomUUID();
  const actorIds = {
    creator: randomUUID(),
    editor: randomUUID(),
    viewer: randomUUID(),
    outsider: randomUUID(),
  };
  const actors = Object.values(actorIds).map((id) => ({
    id,
    displayName: '测试用户',
    username: id,
    phone: null,
    primaryDepartmentId: null,
    lastLoginAt: null,
    createdAt: '2026-11-16T00:00:00Z',
    email: id + '@test.invalid',
    status: 'ACTIVE',
    authVersion: 0,
  }));
  let sessions: JitwordSessionEntity[];
  let binding: {
    id: string;
    businessType: string;
    businessId: string;
    docId: string;
    createdBy: string;
    status: string;
  };
  let audits: object[];
  let grants: any[];
  let remoteFailure: boolean;
  let disabled: boolean;
  let editRevoked: boolean;
  let sessionsService: JitwordSessionService;
  const request = async (
    actor: string | null,
    suffix = '/session',
    body?: object,
    origin = 'http://localhost:5173',
  ) => {
    const response = await fetch(base + '/api/v1/documents/bindings/' + bindingId + suffix, {
      method: 'POST',
      headers: {
        ...(actor ? { Authorization: 'Bearer ' + tokens[actor] } : {}),
        Origin: origin,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return {
      status: response.status,
      cache: response.headers.get('cache-control'),
      body: (await response.json()) as any,
    };
  };
  beforeEach(async () => {
    sessions = [];
    audits = [];
    grants = [];
    remoteFailure = false;
    disabled = false;
    editRevoked = false;
    binding = {
      id: bindingId,
      businessType: 'customer',
      businessId,
      docId: 'offline-doc',
      createdBy: actorIds.creator,
      status: 'ACTIVE',
    };
    const sessionRepo = memoryRepository(sessions);
    const db = {
      query: jest.fn(async () => [{ table: 'offline-session-store' }]),
      getRepository: (entity: unknown): any => {
        if (entity === BusinessDocumentBindingSourceEntity) return { find: async () => [] };
        if (entity === JitwordSessionEntity) return sessionRepo;
        if (entity === BusinessDocumentBindingEntity)
          return {
            findOne: async ({ where }: any) =>
              binding.id === where.id && (!where.status || binding.status === where.status)
                ? { ...binding }
                : null,
          };
        if (entity === UserEntity)
          return { findOneBy: async ({ id }: any) => actors.find((u) => u.id === id) || null };
        return {
          save: async (row: object) => {
            audits.push(row);
            return row;
          },
        };
      },
      transaction: async (fn: (manager: unknown) => unknown): Promise<unknown> => fn(db),
    };
    const crm = {
      get: async (_kind: string, _id: string, userId: string) => {
        if (userId === actorIds.outsider) throw new ForbiddenException('没有访问该业务数据的权限');
        return {
          id: businessId,
          ownerId: actorIds.creator,
          departmentId: 'department-a',
          teamId: null,
        };
      },
    };
    const transport = jest.fn(async (url: string, init: RequestInit) => {
      if (remoteFailure) throw Error('private-upstream-secret');
      if (url.endsWith('/revoke')) return Response.json({ code: 200, data: {} });
      if (!url.endsWith('/embed/tickets')) throw Error('Unexpected offline endpoint');
      const grant = JSON.parse(init.body as string);
      grants.push(grant);
      return Response.json({
        code: 200,
        data: {
          ticket: 'offline-ticket-' + grants.length,
          jti: 'offline-jti-' + grants.length,
          expiresIn: 60,
          sessionExpiresAt: grant.sessionExpiresAt,
          authority: 'host',
          scopes: grant.permission.scopes,
          docId: grant.document.docId,
          origin: grant.origin,
        },
      });
    });
    // Test-only object; never loads or mutates .env or process.env.JITWORD_ENABLED.
    const config = {
      ...readJitwordConfiguration({}),
      enabled: true,
      tenantKey: 'offline-tenant',
      providerKey: 'offline-provider',
      clientSecret: 'offline-secret',
    };
    const jwt = new JwtService({ secret: 'offline-jwt-test-secret-at-least-32-characters' });
    const trace = new TraceContextService();
    const moduleRef = await Test.createTestingModule({
      controllers: [DocumentBindingsController],
      providers: [
        // This explicit offline fixture only exercises the original four CRM kinds.
        // M6 kinds are covered by the real isolated MySQL regression suite.
        ...[TicketService, DeliveryService, SuccessPlanService].map((provide) => ({
          provide,
          useValue: {
            get: async () => {
              throw new Error('M6 business requires real isolated fixture');
            },
          },
        })),
        { provide: LocalDocumentsService, useValue: {} },
        DocumentBindingsService,
        JitwordSessionService,
        JitwordClient,
        TokenService,
        { provide: DataSource, useValue: db },
        { provide: ConfigService, useValue: new ConfigService({ app: { swaggerEnabled: false } }) },
        { provide: JwtService, useValue: jwt },
        {
          provide: UsersService,
          useValue: {
            findActiveById: async (id: string) =>
              disabled ? null : actors.find((u) => u.id === id),
            toAuthUser: (user: unknown) => user,
          },
        },
        { provide: RedisService, useValue: { isAccessTokenDenied: async () => false } },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: CrmService, useValue: crm },
        { provide: FinanceService, useValue: crm },
        {
          provide: PermissionService,
          useValue: { hasPermission: async (id: string) => id !== actorIds.viewer && !editRevoked },
        },
        { provide: DataScopeService, useValue: { canAccess: async () => true } },
        { provide: TraceContextService, useValue: trace },
        { provide: JITWORD_CONFIG, useValue: config },
        { provide: JITWORD_HTTP, useValue: transport },
        {
          provide: QueueService,
          useValue: {
            addJitwordExpiryJob: async () => 'offline-expiry',
            addJitwordRevokeJob: async () => 'offline-revoke',
          },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    app.useGlobalInterceptors(new ResponseInterceptor(trace));
    app.useGlobalFilters(
      new AllExceptionsFilter({ error: jest.fn(), warn: jest.fn() } as any, trace),
    );
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
    sessionsService = app.get(JitwordSessionService);
    tokens = {};
    for (const [name, id] of Object.entries(actorIds))
      tokens[name] = (
        await app.get(TokenService).issueAccessToken(actors.find((a) => a.id === id) as AuthUser, 0)
      ).token;
  });
  afterEach(async () => {
    await app?.close();
  });

  it('issues independent current-actor tickets for creator and another authorized account', async () => {
    const [first, second] = await Promise.all([request('creator'), request('editor')]);
    expect([first.status, second.status]).toEqual([200, 200]);
    expect(first.cache).toBe('no-store');
    expect(first.body.data.ticket).not.toBe(second.body.data.ticket);
    expect(new Set(grants.map((g) => g.externalSubject))).toEqual(
      new Set([actorIds.creator, actorIds.editor]),
    );
    expect(grants.every((g) => g.permission.authority === 'host')).toBe(true);
    expect(JSON.stringify(sessions)).not.toContain('offline-ticket');
    expect(JSON.stringify(audits)).not.toContain('offline-ticket');
  });
  it('issues only read scope to a viewer', async () => {
    const result = await request('viewer');
    expect(result.body.data.permission).toBe('READ');
    expect(grants[0].permission.scopes).toEqual(['document:read']);
    expect(grants[0].ui.readonly).toBe(true);
  });
  it('denies out-of-scope accounts before vendor I/O', async () => {
    expect((await request('outsider')).status).toBe(403);
    expect(grants).toHaveLength(0);
  });
  it('rejects anonymous requests with the real JWT guard', async () => {
    expect((await request(null)).status).toBe(401);
    expect(grants).toHaveLength(0);
  });
  it('rejects disabled accounts', async () => {
    disabled = true;
    expect((await request('editor')).status).toBe(401);
    expect(grants).toHaveLength(0);
  });
  it('rejects absent and archived bindings', async () => {
    binding.id = randomUUID();
    expect((await request('editor')).status).toBe(404);
    binding.id = bindingId;
    binding.status = 'ARCHIVED';
    expect((await request('editor')).status).toBe(404);
    expect(grants).toHaveLength(0);
  });
  it('rejects untrusted origins', async () => {
    expect(
      (await request('editor', '/session', undefined, 'https://untrusted.invalid')).status,
    ).toBe(403);
    expect(grants).toHaveLength(0);
  });
  it('returns a fresh ticket on repeated entry instead of reusing another session', async () => {
    const a = await request('editor');
    const b = await request('editor');
    expect(a.body.data.ticket).not.toBe(b.body.data.ticket);
    expect(a.body.data.sessionId).not.toBe(b.body.data.sessionId);
  });
  it('prevents closing another account session', async () => {
    const a = await request('creator');
    expect((await request('editor', '/session/' + a.body.data.sessionId + '/revoke')).status).toBe(
      409,
    );
    expect(sessions[0].status).toBe('ACTIVE');
  });
  it('blocks signing while revoke is pending, completes idempotent revoke, and reopens read-only', async () => {
    await request('editor');
    editRevoked = true;
    await sessionsService.revokeForUser(actorIds.editor, 'OFFLINE_PERMISSION_CHANGED');
    expect((await request('editor')).status).toBe(409);
    await sessionsService.processRevoke(sessions[0].id);
    await sessionsService.processRevoke(sessions[0].id);
    expect(sessions[0].status).toBe('REVOKED');
    const reopened = await request('editor');
    expect(reopened.body.data.permission).toBe('READ');
    expect(grants[1].permission.scopes).toEqual(['document:read']);
  });
  it('sanitizes remote errors and records failure audit without credentials', async () => {
    remoteFailure = true;
    const result = await request('editor');
    expect(result.status).toBe(502);
    expect(result.body.message).toMatch(/[\u4e00-\u9fff]/);
    expect(JSON.stringify(result.body)).not.toContain('private-upstream-secret');
    expect(audits).toEqual(
      expect.arrayContaining([expect.objectContaining({ result: 'FAILURE' })]),
    );
  });
  it('does not expose webhook or revision routes without a verified vendor contract', async () => {
    for (const suffix of ['/webhook', '/webhook', '/revisions/unknown'])
      expect((await request('editor', suffix, { eventId: 'untrusted-event' })).status).toBe(404);
    expect(grants).toHaveLength(0);
  });
});
