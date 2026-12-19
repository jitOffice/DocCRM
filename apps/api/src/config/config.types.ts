import type { EnvironmentVariables } from './env.validation';

export interface AppConfiguration {
  app: {
    env: EnvironmentVariables['NODE_ENV'];
    port: number;
    prefix: string;
    corsOrigins: string[];
    swaggerEnabled: boolean;
  };
  log: {
    level: EnvironmentVariables['LOG_LEVEL'];
    dir: string;
  };
  database: {
    host: string;
    port: number;
    username: string;
    password: string;
    database: string;
    connectionLimit: number;
    logging: boolean;
  };
  redis: {
    host: string;
    port: number;
    password: string;
    db: number;
    keyPrefix: string;
  };
  falkor: {
    host: string;
    port: number;
    password: string;
    graph: string;
  };
  auth: {
    accessSecret: string;
    accessTtlSeconds: number;
    issuer: string;
    audience: string;
    refreshPepper: string;
    refreshTtlSeconds: number;
    cookieName: string;
    cookieSecure: boolean;
    cookieSameSite: 'lax' | 'strict' | 'none';
    cookieDomain: string;
    loginMaxAttempts: number;
    loginWindowSeconds: number;
    registrationInviteCode: string;
  };
  smtp: {
    host: string;
    port: number;
    secure: boolean;
    email: string;
    token: string;
    fromName: string;
    appName: string;
  };
  seed: {
    email: string;
    password: string;
    name: string;
    resetPassword: boolean;
  };
}
