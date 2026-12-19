import { readJitwordConfiguration } from '../config/jitword.config';
import { JitwordClient } from './jitword.client';
const env = {
  JITWORD_ENABLED: 'true',
  JITWORD_TENANT_KEY: 'test-tenant',
  JITWORD_PROVIDER_KEY: 'test-app',
  JITWORD_CLIENT_SECRET: 'test-secret',
};
describe('M2 credential and upstream boundary checks (no live calls)', () => {
  it.each([
    { JITWORD_ALLOWED_ORIGINS: ',,,' },
    { JITWORD_CLIENT_SECRET: 'your-secret' },
    { JITWORD_CLIENT_SECRET: 'secret\nheader' },
    { VITE_JITWORD_CLIENT_SECRET: 'frontend-secret' },
    { JITWORD_ALLOWED_ORIGINS: 'http://crm.example', CORS_ORIGINS: 'http://crm.example' },
  ])('rejects invalid configuration without printing credential values: %j', (overrides) => {
    expect(() => readJitwordConfiguration({ ...env, ...overrides })).toThrow(/JitWord/);
    try {
      readJitwordConfiguration({ ...env, ...overrides });
    } catch (e) {
      expect((e as Error).message).not.toContain('frontend-secret');
      expect((e as Error).message).not.toContain('secret\nheader');
    }
  });
  it.each([{ jti: '../invalid' }, { expiresIn: 60.5 }, { expiresIn: 300 }])(
    'rejects malformed or overlong-lived ticket response %j',
    async (override) => {
      const transport = jest.fn(async (_url: unknown, init?: RequestInit) =>
        Response.json({
          code: 200,
          data: {
            ticket: 'test-ticket',
            jti: 'valid-jti',
            expiresIn: 60,
            sessionExpiresAt: JSON.parse(init?.body as string).sessionExpiresAt,
            authority: 'host',
            scopes: ['document:read', 'document:edit', 'comment:write'],
            docId: 'doc-1',
            origin: 'http://localhost:5173',
            ...override,
          },
        }),
      );
      const client = new JitwordClient(readJitwordConfiguration(env), transport);
      await expect(
        client.issueTicket({
          actorId: 'user-1',
          displayName: '测试',
          docId: 'doc-1',
          origin: 'http://localhost:5173',
          canEdit: true,
        }),
      ).rejects.toThrow('响应不完整');
    },
  );
  it('creates a private host-controlled document for the current actor using the official API', async () => {
    const transport = jest.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      Response.json({ code: 200, data: { docId: 'new-doc' } }),
    );
    const client = new JitwordClient(readJitwordConfiguration(env), transport);
    expect(
      await client.createDocument({
        actorId: 'current-user',
        name: '测试新文档',
        origin: 'http://localhost:5173',
      }),
    ).toEqual({ docId: 'new-doc' });
    expect(transport.mock.calls[0]).toEqual([
      'https://inner.jitword.com/api/v1/embed/documents',
      expect.objectContaining({
        redirect: 'error',
        headers: { 'Content-Type': 'application/json', 'X-Embed-Client-Secret': 'test-secret' },
        body: expect.stringContaining('"externalSubject":"current-user"'),
      }),
    ]);
    const requestBody = JSON.parse(String(transport.mock.calls[0]?.[1]?.body || '{}'));
    expect(requestBody.permission.authority).toBe('host');
  });
  it('does not retry a failed remote create or follow a redirect carrying credentials', async () => {
    const transport = jest.fn(async () => {
      throw Error('secret upstream body');
    });
    const client = new JitwordClient(readJitwordConfiguration(env), transport);
    await expect(
      client.createDocument({ actorId: 'u', name: '测试', origin: 'http://localhost:5173' }),
    ).rejects.toThrow('暂时不可用');
    expect(transport).toHaveBeenCalledTimes(1);
  });
});
