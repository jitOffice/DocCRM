import type { AppConfiguration } from './config.types';
import { validateEnvironment, type EnvironmentVariables } from './env.validation';

export function configuration(validatedEnv?: EnvironmentVariables): AppConfiguration {
  const env = validatedEnv ?? validateEnvironment(process.env as Record<string, unknown>);

  return {
    app: {
      env: env.NODE_ENV,
      port: env.API_PORT,
      prefix: env.API_PREFIX,
      corsOrigins: env.CORS_ORIGINS.split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
      swaggerEnabled: env.SWAGGER_ENABLED,
    },
    log: {
      level: env.LOG_LEVEL,
      dir: env.LOG_DIR,
    },
    database: {
      host: env.DB_HOST,
      port: env.DB_PORT,
      username: env.DB_USERNAME,
      password: env.DB_PASSWORD,
      database: env.DB_DATABASE,
      connectionLimit: env.DB_CONNECTION_LIMIT,
      logging: env.DB_LOGGING,
    },
    redis: {
      host: env.REDIS_HOST,
      port: env.REDIS_PORT,
      password: env.REDIS_PASSWORD,
      db: env.REDIS_DB,
      keyPrefix: env.REDIS_KEY_PREFIX,
    },
    falkor: {
      host: env.FALKORDB_HOST,
      port: env.FALKORDB_PORT,
      password: env.FALKORDB_PASSWORD,
      graph: env.FALKORDB_GRAPH,
    },
    auth: {
      accessSecret: env.JWT_ACCESS_SECRET,
      accessTtlSeconds: env.JWT_ACCESS_TTL_SECONDS,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      refreshPepper: env.REFRESH_TOKEN_PEPPER,
      refreshTtlSeconds: env.REFRESH_TOKEN_TTL_SECONDS,
      cookieName: env.AUTH_COOKIE_NAME,
      cookieSecure: env.AUTH_COOKIE_SECURE,
      cookieSameSite: env.AUTH_COOKIE_SAME_SITE,
      cookieDomain: env.AUTH_COOKIE_DOMAIN,
      loginMaxAttempts: env.AUTH_LOGIN_MAX_ATTEMPTS,
      loginWindowSeconds: env.AUTH_LOGIN_WINDOW_SECONDS,
      registrationInviteCode: env.REGISTRATION_INVITE_CODE,
    },
    smtp: {
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      email: env.SMTP_EMAIL,
      token: env.SMTP_TOKEN,
      fromName: env.FROM_NAME,
      appName: env.APP_NAME,
    },
    seed: {
      email: env.SEED_ADMIN_EMAIL,
      password: env.SEED_ADMIN_PASSWORD,
      name: env.SEED_ADMIN_NAME,
      resetPassword: env.SEED_ADMIN_RESET_PASSWORD,
    },
  };
}
