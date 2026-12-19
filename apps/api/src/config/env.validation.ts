import * as Joi from 'joi';

export interface EnvironmentVariables {
  NODE_ENV: 'development' | 'test' | 'production';
  API_PORT: number;
  API_PREFIX: string;
  CORS_ORIGINS: string;
  SWAGGER_ENABLED: boolean;
  LOG_LEVEL: 'error' | 'warn' | 'info' | 'http' | 'verbose' | 'debug' | 'silly';
  LOG_DIR: string;

  DB_HOST: string;
  DB_PORT: number;
  DB_USERNAME: string;
  DB_PASSWORD: string;
  DB_DATABASE: string;
  DB_CONNECTION_LIMIT: number;
  DB_LOGGING: boolean;

  REDIS_HOST: string;
  REDIS_PORT: number;
  REDIS_PASSWORD: string;
  REDIS_DB: number;
  REDIS_KEY_PREFIX: string;

  FALKORDB_HOST: string;
  FALKORDB_PORT: number;
  FALKORDB_PASSWORD: string;
  FALKORDB_GRAPH: string;

  JWT_ACCESS_SECRET: string;
  JWT_ACCESS_TTL_SECONDS: number;
  JWT_ISSUER: string;
  JWT_AUDIENCE: string;
  REFRESH_TOKEN_PEPPER: string;
  REFRESH_TOKEN_TTL_SECONDS: number;
  AUTH_COOKIE_NAME: string;
  AUTH_COOKIE_SECURE: boolean;
  AUTH_COOKIE_SAME_SITE: 'lax' | 'strict' | 'none';
  AUTH_COOKIE_DOMAIN: string;
  AUTH_LOGIN_MAX_ATTEMPTS: number;
  AUTH_LOGIN_WINDOW_SECONDS: number;
  REGISTRATION_INVITE_CODE: string;

  SMTP_HOST: string;
  SMTP_PORT: number;
  SMTP_SECURE: boolean;
  SMTP_EMAIL: string;
  SMTP_TOKEN: string;
  FROM_NAME: string;
  APP_NAME: string;

  SEED_ADMIN_EMAIL: string;
  SEED_ADMIN_PASSWORD: string;
  SEED_ADMIN_NAME: string;
  SEED_ADMIN_RESET_PASSWORD: boolean;
}

const schema = Joi.object<EnvironmentVariables>({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  API_PORT: Joi.number().integer().min(1).max(65535).default(3000),
  API_PREFIX: Joi.string()
    .pattern(/^api\/v\d+$/)
    .default('api/v1'),
  CORS_ORIGINS: Joi.string().default('http://localhost:5173,http://127.0.0.1:5173'),
  SWAGGER_ENABLED: Joi.boolean().truthy('true').falsy('false').default(true),
  LOG_LEVEL: Joi.string()
    .valid('error', 'warn', 'info', 'http', 'verbose', 'debug', 'silly')
    .default('info'),
  LOG_DIR: Joi.string().default('logs'),

  DB_HOST: Joi.string().hostname().required(),
  DB_PORT: Joi.number().integer().min(1).max(65535).default(3306),
  DB_USERNAME: Joi.string().required(),
  DB_PASSWORD: Joi.string().min(8).required(),
  DB_DATABASE: Joi.string()
    .pattern(/^[A-Za-z0-9_]+$/)
    .required(),
  DB_CONNECTION_LIMIT: Joi.number().integer().min(1).max(100).default(10),
  DB_LOGGING: Joi.boolean().truthy('true').falsy('false').default(false),

  REDIS_HOST: Joi.string().hostname().required(),
  REDIS_PORT: Joi.number().integer().min(1).max(65535).default(6379),
  REDIS_PASSWORD: Joi.string().min(8).required(),
  REDIS_DB: Joi.number().integer().min(0).max(15).default(0),
  REDIS_KEY_PREFIX: Joi.string().default('doccrm:'),

  FALKORDB_HOST: Joi.string().hostname().required(),
  FALKORDB_PORT: Joi.number().integer().min(1).max(65535).default(6380),
  FALKORDB_PASSWORD: Joi.string().min(8).required(),
  FALKORDB_GRAPH: Joi.string()
    .pattern(/^[A-Za-z][A-Za-z0-9_]*$/)
    .default('doccrm'),

  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_ACCESS_TTL_SECONDS: Joi.number().integer().min(60).max(86400).default(900),
  JWT_ISSUER: Joi.string().default('doccrm'),
  JWT_AUDIENCE: Joi.string().default('doccrm-web'),
  REFRESH_TOKEN_PEPPER: Joi.string().min(32).required(),
  REFRESH_TOKEN_TTL_SECONDS: Joi.number().integer().min(3600).max(2592000).default(604800),
  AUTH_COOKIE_NAME: Joi.string().default('doccrm_refresh'),
  AUTH_COOKIE_SECURE: Joi.boolean().truthy('true').falsy('false').default(false),
  AUTH_COOKIE_SAME_SITE: Joi.string().valid('lax', 'strict', 'none').default('lax'),
  AUTH_COOKIE_DOMAIN: Joi.string().allow('').default(''),
  AUTH_LOGIN_MAX_ATTEMPTS: Joi.number().integer().min(1).max(100).default(5),
  AUTH_LOGIN_WINDOW_SECONDS: Joi.number().integer().min(60).max(86400).default(900),
  REGISTRATION_INVITE_CODE: Joi.string().min(6).max(128).default('jitword168'),

  SMTP_HOST: Joi.string().hostname().allow('').default(''),
  SMTP_PORT: Joi.number().integer().min(1).max(65535).default(465),
  SMTP_SECURE: Joi.boolean().truthy('true').falsy('false').default(true),
  SMTP_EMAIL: Joi.string().email().allow('').default(''),
  SMTP_TOKEN: Joi.string().allow('').default(''),
  FROM_NAME: Joi.string().max(100).default('DocCRM'),
  APP_NAME: Joi.string().max(100).default('DocCRM'),

  SEED_ADMIN_EMAIL: Joi.string().email().default('admin@doccrm.com'),
  SEED_ADMIN_PASSWORD: Joi.string().allow('').default(''),
  SEED_ADMIN_NAME: Joi.string().default('系统管理员'),
  SEED_ADMIN_RESET_PASSWORD: Joi.boolean().truthy('true').falsy('false').default(false),
}).unknown(true);

export function validateEnvironment(config: Record<string, unknown>): EnvironmentVariables {
  const { error, value } = schema.validate(config, {
    abortEarly: false,
    allowUnknown: true,
    convert: true,
  });

  if (error) {
    const details = error.details.map((detail) => detail.message).join('; ');
    throw new Error(`环境变量校验失败: ${details}`);
  }

  const corsOrigins = value.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (corsOrigins.length === 0) {
    throw new Error('环境变量校验失败: CORS_ORIGINS 至少需要一个明确来源');
  }

  for (const origin of corsOrigins) {
    if (origin === '*') {
      throw new Error('环境变量校验失败: CORS_ORIGINS 禁止使用 *');
    }

    try {
      const parsed = new URL(origin);

      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== origin) {
        throw new Error('invalid');
      }
    } catch {
      throw new Error(
        `环境变量校验失败: CORS_ORIGINS 包含无效来源 ${origin}，必须为 http(s) origin 且不带路径`,
      );
    }
  }

  if (value.AUTH_COOKIE_SAME_SITE === 'none' && !value.AUTH_COOKIE_SECURE) {
    throw new Error(
      '环境变量校验失败: AUTH_COOKIE_SAME_SITE=none 时 AUTH_COOKIE_SECURE 必须为 true',
    );
  }

  const smtpConfigured = Boolean(value.SMTP_HOST || value.SMTP_EMAIL || value.SMTP_TOKEN);
  const smtpComplete = Boolean(value.SMTP_HOST && value.SMTP_EMAIL && value.SMTP_TOKEN);

  if (smtpConfigured && !smtpComplete) {
    throw new Error('环境变量校验失败: SMTP_HOST、SMTP_EMAIL、SMTP_TOKEN 必须同时配置');
  }

  if (value.NODE_ENV === 'production') {
    if (!smtpComplete) {
      throw new Error('环境变量校验失败: 生产环境必须配置邮箱验证码 SMTP 服务');
    }

    const insecureValues = [
      value.JWT_ACCESS_SECRET,
      value.REFRESH_TOKEN_PEPPER,
      value.DB_PASSWORD,
      value.REDIS_PASSWORD,
      value.FALKORDB_PASSWORD,
    ].filter((item: string) => item.toLowerCase().includes('change-me'));

    if (insecureValues.length > 0) {
      throw new Error('环境变量校验失败: 生产环境禁止使用示例占位密钥');
    }

    if (!value.AUTH_COOKIE_SECURE) {
      throw new Error('环境变量校验失败: 生产环境 AUTH_COOKIE_SECURE 必须为 true');
    }
  }

  return value;
}
