import { readJitwordConfiguration } from './jitword.config';

const credentials = {
  JITWORD_ENABLED: 'true',
  JITWORD_TENANT_KEY: 'unit-tenant',
  JITWORD_PROVIDER_KEY: 'unit-provider',
  JITWORD_CLIENT_SECRET: 'unit-secret',
};

const lanOrigin = 'http://192.168.31.36:5173';

function developmentLanEnvironment() {
  return {
    ...credentials,
    NODE_ENV: 'development',
    CORS_ORIGINS: `http://localhost:5173,${lanOrigin}`,
    JITWORD_ALLOWED_ORIGINS: `http://localhost:5173,${lanOrigin}`,
  };
}

describe('JitWord origin security policy', () => {
  it('allows an explicitly allowlisted RFC1918 HTTP origin in development', () => {
    const config = readJitwordConfiguration(developmentLanEnvironment());

    expect(config.allowedOrigins).toContain(lanOrigin);
  });

  it('requires the development LAN origin to also exist in the CRM CORS allowlist', () => {
    expect(() =>
      readJitwordConfiguration({
        ...developmentLanEnvironment(),
        CORS_ORIGINS: 'http://localhost:5173',
      }),
    ).toThrow('JitWord 来源必须是 CRM 白名单内的精确来源');
  });

  it('rejects RFC1918 HTTP origins outside development', () => {
    expect(() =>
      readJitwordConfiguration({
        ...developmentLanEnvironment(),
        NODE_ENV: 'production',
      }),
    ).toThrow('JitWord 来源必须是 CRM 白名单内的精确来源');

    expect(() =>
      readJitwordConfiguration({
        ...developmentLanEnvironment(),
        NODE_ENV: 'test',
      }),
    ).toThrow('JitWord 来源必须是 CRM 白名单内的精确来源');
  });

  it('rejects non-private HTTP origins even in development', () => {
    const publicOrigin = 'http://203.0.113.10:5173';

    expect(() =>
      readJitwordConfiguration({
        ...credentials,
        NODE_ENV: 'development',
        CORS_ORIGINS: publicOrigin,
        JITWORD_ALLOWED_ORIGINS: publicOrigin,
      }),
    ).toThrow('JitWord 来源必须是 CRM 白名单内的精确来源');
  });

  it('rejects link-local and non-RFC1918 addresses in development', () => {
    for (const origin of ['http://169.254.10.20:5173', 'http://172.32.0.1:5173']) {
      expect(() =>
        readJitwordConfiguration({
          ...credentials,
          NODE_ENV: 'development',
          CORS_ORIGINS: origin,
          JITWORD_ALLOWED_ORIGINS: origin,
        }),
      ).toThrow('JitWord 来源必须是 CRM 白名单内的精确来源');
    }
  });

  it('continues to allow HTTPS origins in production', () => {
    const origin = 'https://crm.example.com';

    const config = readJitwordConfiguration({
      ...credentials,
      NODE_ENV: 'production',
      CORS_ORIGINS: origin,
      JITWORD_ALLOWED_ORIGINS: origin,
    });

    expect(config.allowedOrigins).toEqual([origin]);
  });
});
