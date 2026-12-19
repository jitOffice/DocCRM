import { validateEnvironment } from './env.validation';

const baseEnv = {
  DB_HOST: '127.0.0.1',
  DB_USERNAME: 'doccrm',
  DB_PASSWORD: 'strong-db-password',
  DB_DATABASE: 'doccrm_dev',
  REDIS_HOST: '127.0.0.1',
  REDIS_PASSWORD: 'strong-redis-password',
  FALKORDB_HOST: '127.0.0.1',
  FALKORDB_PASSWORD: 'strong-falkor-password',
  JWT_ACCESS_SECRET: 'a'.repeat(40),
  REFRESH_TOKEN_PEPPER: 'b'.repeat(40),
  SMTP_HOST: 'smtp.example.com',
  SMTP_EMAIL: 'noreply@example.com',
  SMTP_TOKEN: 'test-smtp-token',
};

describe('validateEnvironment', () => {
  it('accepts a complete environment and applies safe defaults', () => {
    const result = validateEnvironment(baseEnv);

    expect(result.NODE_ENV).toBe('development');
    expect(result.API_PORT).toBe(3000);
    expect(result.API_PREFIX).toBe('api/v1');
    expect(result.AUTH_COOKIE_SAME_SITE).toBe('lax');
    expect(result.AUTH_LOGIN_MAX_ATTEMPTS).toBe(5);
  });

  it('rejects a missing database password', () => {
    const invalid = { ...baseEnv, DB_PASSWORD: '' };

    expect(() => validateEnvironment(invalid)).toThrow('环境变量校验失败');
  });

  it('rejects short JWT secrets', () => {
    const invalid = { ...baseEnv, JWT_ACCESS_SECRET: 'too-short' };

    expect(() => validateEnvironment(invalid)).toThrow('环境变量校验失败');
  });

  it('rejects placeholder secrets and insecure cookies in production', () => {
    const invalid = {
      ...baseEnv,
      NODE_ENV: 'production',
      DB_PASSWORD: 'change-me-strong-db-password',
    };

    expect(() => validateEnvironment(invalid)).toThrow('生产环境禁止使用示例占位密钥');
  });

  it('requires secure cookies in production', () => {
    const invalid = {
      ...baseEnv,
      NODE_ENV: 'production',
      AUTH_COOKIE_SECURE: 'false',
    };

    expect(() => validateEnvironment(invalid)).toThrow('AUTH_COOKIE_SECURE 必须为 true');
  });

  it('rejects wildcard and malformed CORS origins', () => {
    expect(() => validateEnvironment({ ...baseEnv, CORS_ORIGINS: '*' })).toThrow(
      'CORS_ORIGINS 禁止使用 *',
    );
    expect(() =>
      validateEnvironment({ ...baseEnv, CORS_ORIGINS: 'http://localhost:5173/path' }),
    ).toThrow('CORS_ORIGINS 包含无效来源');
    expect(() => validateEnvironment({ ...baseEnv, CORS_ORIGINS: '' })).toThrow('CORS_ORIGINS');
  });

  it('rejects partially configured SMTP credentials', () => {
    expect(() => validateEnvironment({ ...baseEnv, SMTP_TOKEN: '' })).toThrow(
      'SMTP_HOST、SMTP_EMAIL、SMTP_TOKEN 必须同时配置',
    );
  });

  it('requires SMTP credentials in production because registration uses email verification', () => {
    expect(() =>
      validateEnvironment({
        ...baseEnv,
        NODE_ENV: 'production',
        SMTP_HOST: '',
        SMTP_EMAIL: '',
        SMTP_TOKEN: '',
      }),
    ).toThrow('生产环境必须配置邮箱验证码 SMTP 服务');
  });

  it('requires Secure when SameSite=None is configured', () => {
    expect(() =>
      validateEnvironment({
        ...baseEnv,
        AUTH_COOKIE_SAME_SITE: 'none',
        AUTH_COOKIE_SECURE: 'false',
      }),
    ).toThrow('AUTH_COOKIE_SAME_SITE=none 时 AUTH_COOKIE_SECURE 必须为 true');

    expect(
      validateEnvironment({
        ...baseEnv,
        AUTH_COOKIE_SAME_SITE: 'none',
        AUTH_COOKIE_SECURE: 'true',
      }).AUTH_COOKIE_SAME_SITE,
    ).toBe('none');
  });
});
