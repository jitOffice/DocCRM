import { readJitwordConfiguration } from '../config/jitword.config';
import { JitwordClient } from './jitword.client';
describe('JitWord adapter unit tests (no live credentials or real remote calls)', () => {
  const env = {
    JITWORD_ENABLED: 'true',
    JITWORD_TENANT_KEY: 'unit-tenant',
    JITWORD_PROVIDER_KEY: 'unit-provider',
    JITWORD_CLIENT_SECRET: 'unit-secret',
    CORS_ORIGINS: 'http://127.0.0.1:5173',
  };
  const grant = {
    actorId: 'actor-1',
    displayName: '单元测试用户',
    docId: 'doc-1',
    origin: 'http://127.0.0.1:5173',
    canEdit: false,
  };
  it('requires credentials only when enabled, pins v1 and rejects invalid expiry', () => {
    expect(() => readJitwordConfiguration({ JITWORD_ENABLED: 'true' })).toThrow(
      'JITWORD_CLIENT_SECRET',
    );
    expect(() => readJitwordConfiguration({ JITWORD_SDK_CHANNEL: 'latest' })).toThrow();
    expect(() => readJitwordConfiguration({ JITWORD_TICKET_TTL_SECONDS: '301' })).toThrow();
    expect(() => readJitwordConfiguration({ JITWORD_SESSION_TTL_SECONDS: '86401' })).toThrow();
    expect(readJitwordConfiguration({}).sessionTtlSeconds).toBe(900);
    expect(readJitwordConfiguration({ JITWORD_SESSION_TTL_SECONDS: '300' }).sessionTtlSeconds).toBe(
      300,
    );
    expect(
      readJitwordConfiguration({ JITWORD_SESSION_TTL_SECONDS: '86400' }).sessionTtlSeconds,
    ).toBe(86400);
    expect(readJitwordConfiguration({}).sdkUrl).toContain('/iframe-sdk/v1/loader.js');
  });
  it('does not make a remote request when unconfigured and does not expose secrets in status', async () => {
    const http = jest.fn();
    const client = new JitwordClient(readJitwordConfiguration({}), http);
    await expect(client.issueTicket(grant)).rejects.toThrow('当前未启用');
    expect(http).not.toHaveBeenCalled();
    const status = new JitwordClient(readJitwordConfiguration(env), http).status();
    expect(JSON.stringify(status)).not.toContain('unit-secret');
    expect(status.ticketIssuanceEnabled).toBe(true);
    expect(status.tenantKey).toBe('unit-tenant');
    expect(status.providerKey).toBe('unit-provider');
    expect(status.liveIntegrationVerified).toBe(false);
    expect(status.pending).not.toContain('业务文档绑定');
    expect(status.pending).toContain('Webhook 完整签名与事件载荷契约');
    expect(
      new JitwordClient(readJitwordConfiguration({}), http).status().ticketIssuanceEnabled,
    ).toBe(false);
  });
  it('rejects an untrusted origin before requesting a ticket', async () => {
    const http = jest.fn();
    const client = new JitwordClient(readJitwordConfiguration(env), http);
    await expect(
      client.issueTicket({ ...grant, origin: 'https://evil.example' }),
    ).rejects.toThrow();
    expect(http).not.toHaveBeenCalled();
  });
  it('uses the authenticated current actor and read-only host authority, obtaining a new ticket each time', async () => {
    const http = jest.fn().mockImplementation(async (_url, init) => {
      const requestBody = JSON.parse(init.body as string);
      return Response.json({
        code: 200,
        data: {
          ticket: 'unit-ticket',
          jti: 'unit-jti',
          expiresIn: 60,
          sessionExpiresAt: requestBody.sessionExpiresAt,
          authority: 'host',
          scopes: ['document:read'],
          docId: grant.docId,
          origin: grant.origin,
        },
      });
    });
    const client = new JitwordClient(readJitwordConfiguration(env), http);
    const issued = await client.issueTicket(grant);
    await client.issueTicket(grant);
    expect(http).toHaveBeenCalledTimes(2);
    const body = JSON.parse(http.mock.calls[0][1].body);
    expect(body.externalSubject).toBe('actor-1');
    expect(body.permission.authority).toBe('host');
    expect(body.permission.scopes).toEqual(['document:read']);
    expect(body.ui.readonly).toBe(true);
    expect(new Date(body.sessionExpiresAt).getTime()).toBeGreaterThan(Date.now() + 14 * 60 * 1000);
    expect(new Date(issued.sessionExpiresAt).getTime()).toBeGreaterThan(
      Date.now() + 14 * 60 * 1000,
    );
    expect(http.mock.calls[0][0]).toBe('https://inner.jitword.com/api/v1/embed/tickets');
  });

  it('requires the provider to confirm host authority, the exact document, origin and requested scopes', async () => {
    const invalidResponses = [
      { authority: 'document' },
      { docId: 'another-document' },
      { origin: 'https://another.example' },
      { scopes: [] },
      { scopes: ['document:read', 'document:edit'] },
      { scopes: ['document:read', 'document:read'] },
    ];
    for (const invalid of invalidResponses) {
      const http = jest.fn().mockImplementation(async (url: string, init?: RequestInit) => {
        if (url.endsWith('/embed/tickets')) {
          const requestBody = JSON.parse(String(init?.body || '{}'));
          return Response.json({
            code: 200,
            data: {
              ticket: 'undelivered-ticket',
              jti: 'undelivered-jti',
              expiresIn: 60,
              sessionExpiresAt: requestBody.sessionExpiresAt,
              authority: 'host',
              scopes: ['document:read'],
              docId: grant.docId,
              origin: grant.origin,
              ...invalid,
            },
          });
        }
        return Response.json({ code: 200, data: {} });
      });
      const client = new JitwordClient(readJitwordConfiguration(env), http);
      await expect(client.issueTicket(grant)).rejects.toThrow('响应不完整或与申请权限不一致');
      expect(http).toHaveBeenCalledTimes(2);
      expect(http.mock.calls[1][0]).toBe(
        'https://inner.jitword.com/api/v1/embed/tickets/undelivered-jti/revoke',
      );
    }
  });

  it('accepts the full editor scope set only when the provider confirms every requested scope', async () => {
    const http = jest.fn().mockImplementation(async (_url, init) => {
      const requestBody = JSON.parse(init.body as string);
      return Response.json({
        code: 200,
        data: {
          ticket: 'editor-ticket',
          jti: 'editor-jti',
          expiresIn: 60,
          sessionExpiresAt: requestBody.sessionExpiresAt,
          authority: 'host',
          scopes: ['document:read', 'document:edit', 'comment:write'],
          docId: grant.docId,
          origin: grant.origin,
        },
      });
    });
    const client = new JitwordClient(readJitwordConfiguration(env), http);
    await expect(client.issueTicket({ ...grant, canEdit: true })).resolves.toMatchObject({
      ticket: 'editor-ticket',
      jti: 'editor-jti',
    });
  });

  it('rejects a missing or mismatched remote session hard-expiry acknowledgement', async () => {
    const http = jest.fn().mockResolvedValue(
      Response.json({
        code: 200,
        data: {
          ticket: 'unit-ticket',
          jti: 'unit-jti',
          expiresIn: 60,
          sessionExpiresAt: null,
          authority: 'host',
          scopes: ['document:read'],
          docId: grant.docId,
          origin: grant.origin,
        },
      }),
    );
    const client = new JitwordClient(readJitwordConfiguration(env), http);
    await expect(client.issueTicket(grant)).rejects.toThrow('响应不完整或与申请权限不一致');
  });

  it('normalizes the real epoch-millisecond session cutoff without changing the authorized deadline', async () => {
    let requested = '';
    const transport = jest.fn(async (_url: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      requested = body.sessionExpiresAt;
      return Response.json({
        code: 200,
        data: {
          ticket: 'unit-ms-ticket',
          jti: 'unit-ms-jti',
          expiresIn: 60,
          sessionExpiresAt: Date.parse(requested),
          authority: 'host',
          scopes: ['document:read'],
          docId: grant.docId,
          origin: grant.origin,
        },
      });
    });
    const issued = await new JitwordClient(readJitwordConfiguration(env), transport).issueTicket(
      grant,
    );
    expect(issued.sessionExpiresAt).toBe(requested);
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it.each([0, 1, Number.MAX_SAFE_INTEGER, 1.5, -1, 900])(
    'rejects a mismatched numeric cutoff %s and revokes the undelivered ticket',
    async (value) => {
      const transport = jest.fn(async (url: Parameters<typeof fetch>[0]) =>
        Response.json({
          code: 200,
          data: String(url).endsWith('/revoke')
            ? {}
            : {
                ticket: 'unit-ms-ticket',
                jti: 'unit-ms-jti',
                expiresIn: 60,
                sessionExpiresAt: value,
                authority: 'host',
                scopes: ['document:read'],
                docId: grant.docId,
                origin: grant.origin,
              },
        }),
      );
      await expect(
        new JitwordClient(readJitwordConfiguration(env), transport).issueTicket(grant),
      ).rejects.toThrow('响应不完整');
      expect(transport).toHaveBeenCalledTimes(2);
    },
  );
  it('sanitizes upstream failures and does not fabricate document content or accept unsigned webhooks', async () => {
    const client = new JitwordClient(
      readJitwordConfiguration(env),
      jest.fn().mockRejectedValue(new Error('unit-secret SQL internal')),
    );
    await expect(client.issueTicket(grant)).rejects.toThrow('在线文档服务暂时不可用');
    expect(() => client.getRevisionContent()).toThrow('尚未确认');
    expect(() => client.verifyWebhook()).toThrow('尚未确认');
  });
  it('revokes only the persisted session identifier using the documented endpoint', async () => {
    const http = jest.fn().mockImplementation(async () => Response.json({ code: 200, data: {} }));
    const client = new JitwordClient(readJitwordConfiguration(env), http);
    await client.revokeSession('unit-jti');
    expect(http.mock.calls[0][0]).toBe(
      'https://inner.jitword.com/api/v1/embed/tickets/unit-jti/revoke',
    );
    const disabled = new JitwordClient(
      readJitwordConfiguration({ ...env, JITWORD_ENABLED: 'false' }),
      http,
    );
    await disabled.revokeSession('unit-jti');
    expect(http).toHaveBeenCalledTimes(2);
    await expect(disabled.issueTicket(grant)).rejects.toThrow('当前未启用');
    await expect(client.revokeSession('../other')).rejects.toThrow();
  });
  it('waits for a newly saved document to become exportable without reusing its one-time ticket', async () => {
    const transport = jest
      .fn()
      .mockResolvedValueOnce(Response.json({ code: 200, data: { token: 'export-token' } }))
      .mockResolvedValueOnce(new Response('Not persisted yet', { status: 404 }))
      .mockResolvedValueOnce(new Response(new Uint8Array([80, 75, 3, 4])));
    const client = new JitwordClient(readJitwordConfiguration(env), transport);
    const result = await client.exportDocx({
      ticket: 'one-use',
      docId: 'saved-doc',
      origin: grant.origin,
    });
    expect(result).toEqual(Buffer.from([80, 75, 3, 4]));
    expect(transport).toHaveBeenCalledTimes(3);
    expect(
      transport.mock.calls.filter(([url]) => String(url).endsWith('/embed/session')),
    ).toHaveLength(1);
    expect(
      transport.mock.calls.filter(([url]) => String(url).includes('/export/docx/')),
    ).toHaveLength(2);
  });
  it('does not retry an export authorization denial', async () => {
    const transport = jest
      .fn()
      .mockResolvedValueOnce(Response.json({ code: 200, data: { token: 'export-token' } }))
      .mockResolvedValueOnce(new Response('Denied', { status: 403 }));
    const client = new JitwordClient(readJitwordConfiguration(env), transport);
    await expect(
      client.exportDocx({ ticket: 'one-use', docId: 'saved-doc', origin: grant.origin }),
    ).rejects.toThrow('正文导出未完成');
    expect(transport).toHaveBeenCalledTimes(2);
  });
});
