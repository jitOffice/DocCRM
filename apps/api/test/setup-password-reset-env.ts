import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import * as dotenv from 'dotenv';
dotenv.config({ path: resolve(__dirname, '../../../.env') });
process.env.NODE_ENV = 'test';
process.env.DB_DATABASE = 'doccrm_test';
process.env.DB_LOGGING = 'false';
process.env.REDIS_DB = '1';
process.env.REDIS_KEY_PREFIX = 'doccrm:password-reset-test:' + process.pid + ':';
process.env.SWAGGER_ENABLED = 'false';
process.env.LOG_LEVEL = 'error';
process.env.LOG_DIR = resolve(tmpdir(), 'doccrm-password-reset-' + process.pid);
process.env.JITWORD_ALLOWED_ORIGINS = 'http://127.0.0.1:5173,http://localhost:5173';
if (process.env.DOCCRM_PASSWORD_RESET_LIVE !== '1') {
  process.env.JITWORD_ENABLED = 'false';
  process.env.JITWORD_TENANT_KEY = '';
  process.env.JITWORD_PROVIDER_KEY = '';
  process.env.JITWORD_CLIENT_SECRET = '';
}
