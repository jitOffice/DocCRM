import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import * as dotenv from 'dotenv';

dotenv.config({ path: resolve(__dirname, '../../../.env') });

// Integration tests must never touch the development database.
process.env.NODE_ENV = 'test';
process.env.DB_DATABASE = 'doccrm_test';
process.env.REDIS_DB = '1';
process.env.FALKORDB_GRAPH = 'doccrm_m0_test';
process.env.SWAGGER_ENABLED = 'false';
process.env.LOG_LEVEL = 'error';
process.env.DOCUMENT_STORAGE_DIR = resolve(tmpdir(), 'doccrm-document-integration-' + process.pid);
process.env.TICKET_STORAGE_DIR = resolve(process.env.DOCUMENT_STORAGE_DIR, 'ticket-attachments');
process.env.AI_KEY_FILE = resolve(tmpdir(), 'doccrm-ai-' + process.pid, 'provider.key');
process.env.AI_ENCRYPTION_KEY = '';
process.env.AI_ALLOWED_ORIGINS =
  process.env.DOCCRM_AI_TEST_ORIGINS || 'http://127.0.0.1:11434,http://localhost:11434';
// Network JitWord integration remains deferred even when local credentials exist.
process.env.JITWORD_ENABLED = 'false';
process.env.JITWORD_TENANT_KEY = '';
process.env.JITWORD_PROVIDER_KEY = '';
process.env.JITWORD_CLIENT_SECRET = '';

// Tests use loopback origins independently of the developer's LAN configuration.
process.env.JITWORD_ALLOWED_ORIGINS = 'http://127.0.0.1:5173,http://localhost:5173';
