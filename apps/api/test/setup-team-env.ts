import { join } from 'node:path';
import { tmpdir } from 'node:os';
import './setup-env';
process.env.REDIS_KEY_PREFIX = 'doccrm:team-test:' + process.pid + ':';
process.env.LOG_DIR = join(tmpdir(), 'doccrm-team-test-' + process.pid);

process.env.CORS_ORIGINS = 'http://127.0.0.1:5186,http://127.0.0.1:5173,http://localhost:5173';
