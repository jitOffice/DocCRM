#!/usr/bin/env node
/**
 * DocCRM 跨平台一键部署脚本（本地构建 → 上传产物到服务器 → 零拉码启动）
 * 支持 Windows / macOS / Linux，换新电脑只要配置好 ssh hua（或传入 --host），执行一行即可完成全量部署：
 *   node scripts/deploy-hua.mjs
 *
 * 可选参数：
 *   --host <ssh-host>      SSH 主机别名或 user@ip（默认：hua）
 *   --env-file <path>      部署密钥/覆盖配置文件（默认：.env.deploy）
 *   --skip-install         跳过本地 pnpm install
 *   --skip-build           跳过本地 pnpm build（复用已有 dist/）
 *   --skip-seed            跳过远端权限种子同步
 *   --skip-nginx           跳过远端 OpenResty 反代配置更新
 *   --skip-falkor          跳过远端 FalkorDB 容器检查
 *   --force-remote-deps    强制重装远端 Linux 生产依赖
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '..');
const DEFAULT_DEPLOY_ENV_FILE = join(REPO_ROOT, '.env.deploy');

const REQUIRED_SECRET_KEYS = [
  'DB_PASSWORD',
  'REDIS_PASSWORD',
  'SMTP_TOKEN',
  'SEED_ADMIN_PASSWORD',
  'REGISTRATION_INVITE_CODE',
];

// ============================================================================
// 线上部署非敏感基础配置（所有密码/密钥均从环境变量或 .env.deploy 读取，严禁硬编码；
// JWT_ACCESS_SECRET / REFRESH_TOKEN_PEPPER / FALKORDB_PASSWORD 在服务器首次自动生成并持久保留）
// ============================================================================
const CONFIG = {
  sshHost: 'hua',
  domain: 'crm.jitword.com',
  siteOrigin: 'https://crm.jitword.com',
  backendDir: '/www/crm',
  frontendDir: '/opt/1panel/www/sites/crm.jitword.com/index',
  dataDir: '/www/crm/var',
  openrestyConf: '/opt/1panel/www/conf.d/crm.jitword.com.conf',
  pm2AppName: 'doccrm-api',

  env: {
    NODE_ENV: 'production',
    API_PORT: '5005',
    API_PREFIX: 'api/v1',
    CORS_ORIGINS: 'https://crm.jitword.com',
    SWAGGER_ENABLED: 'false',
    LOG_LEVEL: 'info',

    DB_HOST: '127.0.0.1',
    DB_PORT: '3306',
    DB_USERNAME: 'aicrm',
    DB_DATABASE: 'aicrm',
    DB_CONNECTION_LIMIT: '10',
    DB_LOGGING: 'false',

    REDIS_HOST: '127.0.0.1',
    REDIS_PORT: '6379',
    REDIS_DB: '0',
    REDIS_KEY_PREFIX: 'doccrm:',

    FALKORDB_HOST: '127.0.0.1',
    FALKORDB_PORT: '6381',
    FALKORDB_GRAPH: 'doccrm',

    JWT_ACCESS_TTL_SECONDS: '900',
    JWT_ISSUER: 'doccrm',
    JWT_AUDIENCE: 'doccrm-web',
    REFRESH_TOKEN_TTL_SECONDS: '604800',
    AUTH_COOKIE_NAME: 'doccrm_refresh',
    AUTH_COOKIE_SECURE: 'true',
    AUTH_COOKIE_SAME_SITE: 'lax',
    AUTH_COOKIE_DOMAIN: '',
    AUTH_LOGIN_MAX_ATTEMPTS: '5',
    AUTH_LOGIN_WINDOW_SECONDS: '900',

    SMTP_HOST: 'smtp.exmail.qq.com',
    SMTP_PORT: '465',
    SMTP_SECURE: 'true',
    SMTP_EMAIL: 'lowcode@turntip.cn',
    FROM_NAME: 'DocCRM',
    APP_NAME: 'DocCRM',

    SEED_ADMIN_EMAIL: 'admin@jitword.com',
    SEED_ADMIN_NAME: '系统管理员',
    SEED_ADMIN_RESET_PASSWORD: 'false',

    VITE_API_BASE_URL: '/api/v1',

    JITWORD_ENABLED: 'true',
    JITWORD_API_BASE_URL: 'https://inner.jitword.com/api/v1',
    JITWORD_EDITOR_URL: 'https://inner.jitword.com/px-editor',
    JITWORD_SDK_CHANNEL: 'v1',
    JITWORD_TENANT_KEY: 'crm',
    JITWORD_PROVIDER_KEY: 'crm',
    JITWORD_ALLOWED_ORIGINS: 'https://crm.jitword.com',
    JITWORD_TIMEOUT_MS: '10000',
    JITWORD_TICKET_TTL_SECONDS: '60',
    JITWORD_SESSION_TTL_SECONDS: '900',

    AI_ALLOWED_ORIGINS: 'https://api.deepseek.com',
  },
};

function parseEnvContent(content) {
  const result = {};
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

function isPlaceholderSecret(value) {
  const normalized = value.trim().toLowerCase();
  return (
    !normalized ||
    normalized.includes('change-me') ||
    normalized.includes('replace-with') ||
    /^<.*>$/.test(normalized)
  );
}

function resolveDeployEnv(envFilePath) {
  let fileEnv = {};
  if (existsSync(envFilePath)) {
    fileEnv = parseEnvContent(readFileSync(envFilePath, 'utf8'));
  }

  const merged = { ...CONFIG.env };
  const candidateKeys = new Set([
    ...Object.keys(CONFIG.env),
    ...REQUIRED_SECRET_KEYS,
    'JITWORD_CLIENT_SECRET',
    ...Object.keys(fileEnv),
  ]);

  for (const key of candidateKeys) {
    if (key === 'DEPLOY_SSH_HOST') continue;
    const fromProcess = process.env[key];
    if (typeof fromProcess === 'string' && fromProcess.length > 0) {
      merged[key] = fromProcess;
    } else if (typeof fileEnv[key] === 'string' && fileEnv[key].length > 0) {
      merged[key] = fileEnv[key];
    }
  }

  const requiredKeys = [...REQUIRED_SECRET_KEYS];
  if (merged.JITWORD_ENABLED === 'true') {
    requiredKeys.push('JITWORD_CLIENT_SECRET');
  }

  const missing = requiredKeys.filter(
    (key) => typeof merged[key] !== 'string' || isPlaceholderSecret(merged[key]),
  );
  if (missing.length > 0) {
    throw new Error(
      `缺少或未替换部署密钥: ${missing.join(', ')}。请复制 scripts/deploy-hua.env.example 为 .env.deploy 并填写真实值（或通过环境变量 / --env-file 提供）`,
    );
  }

  return {
    sshHostOverride: process.env.DEPLOY_SSH_HOST || fileEnv.DEPLOY_SSH_HOST || '',
    env: merged,
  };
}

function parseArgs(argv) {
  const opts = {
    sshHost: CONFIG.sshHost,
    sshHostExplicit: false,
    envFile: DEFAULT_DEPLOY_ENV_FILE,
    skipInstall: false,
    skipBuild: false,
    skipSeed: false,
    skipNginx: false,
    skipFalkor: false,
    forceRemoteDeps: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--host' && argv[i + 1]) {
      opts.sshHost = argv[++i];
      opts.sshHostExplicit = true;
    } else if (arg.startsWith('--host=')) {
      opts.sshHost = arg.slice('--host='.length);
      opts.sshHostExplicit = true;
    } else if (arg === '--env-file' && argv[i + 1]) {
      opts.envFile = resolve(REPO_ROOT, argv[++i]);
    } else if (arg.startsWith('--env-file=')) {
      opts.envFile = resolve(REPO_ROOT, arg.slice('--env-file='.length));
    } else if (arg === '--skip-install') {
      opts.skipInstall = true;
    } else if (arg === '--skip-build') {
      opts.skipBuild = true;
    } else if (arg === '--skip-seed') {
      opts.skipSeed = true;
    } else if (arg === '--skip-nginx') {
      opts.skipNginx = true;
    } else if (arg === '--skip-falkor') {
      opts.skipFalkor = true;
    } else if (arg === '--force-remote-deps') {
      opts.forceRemoteDeps = true;
    } else if (arg === '-h' || arg === '--help') {
      console.log(
        [
          '用法: node scripts/deploy-hua.mjs [选项]',
          '  --host <ssh-host>      SSH 主机别名或 user@ip（默认：hua）',
          '  --env-file <path>      部署密钥/覆盖配置文件（默认：.env.deploy）',
          '  --skip-install         跳过本地 pnpm install',
          '  --skip-build           跳过本地 pnpm build',
          '  --skip-seed            跳过远端权限种子同步',
          '  --skip-nginx           跳过远端 OpenResty 反代配置更新',
          '  --skip-falkor          跳过远端 FalkorDB 容器检查',
          '  --force-remote-deps    强制重装远端 Linux 生产依赖',
        ].join('\n'),
      );
      process.exit(0);
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
  }
  return opts;
}

function logStep(msg) {
  console.log(`\n==> ${msg}`);
}

function run(command, args, options = {}) {
  const isWin = process.platform === 'win32';
  const useShell = options.shell ?? (isWin && (command === 'pnpm' || command === 'npm'));
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? REPO_ROOT,
    env: options.env ?? process.env,
    stdio: options.stdio ?? 'inherit',
    shell: useShell,
    encoding: 'utf8',
  });
  if (result.error) {
    throw new Error(`执行 ${command} 失败: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`命令退出码非 0 (${result.status}): ${command} ${args.join(' ')}`);
  }
  return result;
}

function assertCommand(command) {
  const isWin = process.platform === 'win32';
  const check = spawnSync(command, ['--version'], {
    stdio: 'ignore',
    shell: isWin && command === 'pnpm',
  });
  if (check.error && check.error.code === 'ENOENT') {
    throw new Error(`本机未找到必需命令: ${command}，请先安装并加入 PATH`);
  }
}

function buildRemoteScript() {
  return `#!/usr/bin/env bash
set -euo pipefail

RELEASE_DIR="$1"
CONFIG_JSON="\${RELEASE_DIR}/deploy-config.json"

cleanup() {
  rm -rf "\${RELEASE_DIR}"
}
trap cleanup EXIT

log_info() { printf '\\033[0;36m[REMOTE]\\033[0m %s\\n' "$*"; }
log_ok()   { printf '\\033[0;32m[OK]\\033[0m %s\\n' "$*"; }
log_warn() { printf '\\033[1;33m[WARN]\\033[0m %s\\n' "$*"; }
log_err()  { printf '\\033[0;31m[ERR]\\033[0m %s\\n' "$*" >&2; }

for cmd in node npm pm2 rsync tar curl; do
  if ! command -v "\${cmd}" >/dev/null 2>&1; then
    log_err "服务器缺少必需命令: \${cmd}"
    exit 1
  fi
done

cfg_get() {
  node -e '
    const fs = require("fs");
    const data = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const keys = process.argv[2].split(".");
    let cur = data;
    for (const k of keys) cur = cur?.[k];
    if (cur !== undefined && cur !== null) process.stdout.write(String(cur));
  ' "\${CONFIG_JSON}" "$1"
}

BACKEND_DIR="$(cfg_get backendDir)"
FRONTEND_DIR="$(cfg_get frontendDir)"
DATA_DIR="$(cfg_get dataDir)"
OPENRESTY_CONF="$(cfg_get openrestyConf)"
PM2_APP_NAME="$(cfg_get pm2AppName)"
SITE_ORIGIN="$(cfg_get siteOrigin)"
API_PORT="$(cfg_get env.API_PORT)"
DB_HOST="$(cfg_get env.DB_HOST)"
DB_PORT="$(cfg_get env.DB_PORT)"
REDIS_HOST="$(cfg_get env.REDIS_HOST)"
REDIS_PORT="$(cfg_get env.REDIS_PORT)"
FALKOR_HOST="$(cfg_get env.FALKORDB_HOST)"
FALKOR_PORT="$(cfg_get env.FALKORDB_PORT)"
SKIP_SEED="$(cfg_get flags.skipSeed)"
SKIP_NGINX="$(cfg_get flags.skipNginx)"
SKIP_FALKOR="$(cfg_get flags.skipFalkor)"
FORCE_DEPS="$(cfg_get flags.forceRemoteDeps)"

if [[ "\${FRONTEND_DIR}" == "/" || "\${FRONTEND_DIR}" == "\${BACKEND_DIR}" ]]; then
  log_err "非法的目标目录配置"
  exit 1
fi

mkdir -p "\${BACKEND_DIR}" "\${DATA_DIR}/logs" "\${DATA_DIR}/documents" "\${DATA_DIR}/ticket-attachments" "\${DATA_DIR}/keys"
chmod 750 "\${DATA_DIR}" "\${DATA_DIR}/logs" "\${DATA_DIR}/documents" "\${DATA_DIR}/ticket-attachments" "\${DATA_DIR}/keys"

# 1. 生成/同步服务器 .env（保留已有的随机 JWT_ACCESS_SECRET / REFRESH_TOKEN_PEPPER / FALKORDB_PASSWORD）
ENV_FILE="\${BACKEND_DIR}/.env"
log_info "同步生产配置到 \${ENV_FILE}..."
node -e '
  const fs = require("fs");
  const crypto = require("crypto");
  const cfg = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  const envFile = process.argv[2];

  const existing = {};
  if (fs.existsSync(envFile)) {
    for (const raw of fs.readFileSync(envFile, "utf8").split(/\\r?\\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const idx = line.indexOf("=");
      if (idx === -1) continue;
      const k = line.slice(0, idx).trim();
      let v = line.slice(idx + 1).trim();
      if ((v.startsWith("\\"") && v.endsWith("\\"")) || (v.startsWith("\\x27") && v.endsWith("\\x27"))) {
        v = v.slice(1, -1);
      }
      existing[k] = v;
    }
  }

  const keepOrGen = (key, bytes, minLen) => {
    const val = existing[key] || "";
    if (val.length >= minLen && !val.toLowerCase().includes("change-me")) return val;
    return crypto.randomBytes(bytes).toString("base64url");
  };

  const merged = {
    ...cfg.env,
    LOG_DIR: cfg.dataDir + "/logs",
    DOCUMENT_STORAGE_DIR: cfg.dataDir + "/documents",
    TICKET_STORAGE_DIR: cfg.dataDir + "/ticket-attachments",
    AI_KEY_FILE: cfg.dataDir + "/keys/ai-provider.key",
    JWT_ACCESS_SECRET: keepOrGen("JWT_ACCESS_SECRET", 32, 32),
    REFRESH_TOKEN_PEPPER: keepOrGen("REFRESH_TOKEN_PEPPER", 32, 32),
    FALKORDB_PASSWORD: keepOrGen("FALKORDB_PASSWORD", 24, 16),
  };

  const lines = [
    "# Managed by scripts/deploy-hua.mjs (production)",
    ...Object.entries(merged).map(([k, v]) => \`\${k}=\${v}\`),
    "",
  ];
  fs.writeFileSync(envFile, lines.join("\\n"), { mode: 0o600 });
  fs.chmodSync(envFile, 0o600);
' "\${CONFIG_JSON}" "\${ENV_FILE}"
log_ok "生产配置已就绪 (\${ENV_FILE})"

env_get() {
  node -e '
    const fs = require("fs");
    const lines = fs.readFileSync(process.argv[1], "utf8").split(/\\r?\\n/);
    const key = process.argv[2];
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (!line || line.startsWith("#")) continue;
      const idx = line.indexOf("=");
      if (idx === -1) continue;
      if (line.slice(0, idx).trim() !== key) continue;
      process.stdout.write(line.slice(idx + 1).trim());
      process.exit(0);
    }
  ' "\${ENV_FILE}" "$1"
}

# 2. 确保 FalkorDB 容器在 127.0.0.1:6381 运行（避开 6380 的 jitknow-redis）
FALKOR_PWD="$(env_get FALKORDB_PASSWORD)"
if [[ "\${SKIP_FALKOR}" != "true" && ( "\${FALKOR_HOST}" == "127.0.0.1" || "\${FALKOR_HOST}" == "localhost" ) ]]; then
  if command -v docker >/dev/null 2>&1; then
    if docker ps --format '{{.Names}}' | grep -qx 'doccrm-falkordb'; then
      log_ok "FalkorDB 容器 doccrm-falkordb 已在运行"
    elif docker ps -a --format '{{.Names}}' | grep -qx 'doccrm-falkordb'; then
      log_info "启动已存在的 doccrm-falkordb 容器..."
      docker start doccrm-falkordb >/dev/null
    else
      log_info "拉起 FalkorDB 容器 (仅绑定 127.0.0.1:\${FALKOR_PORT}->6379)..."
      tmp_falkor_env="$(mktemp)"
      chmod 600 "\${tmp_falkor_env}"
      printf 'REDIS_ARGS=--requirepass %s --appendonly yes --appendfsync everysec\\n' "\${FALKOR_PWD}" > "\${tmp_falkor_env}"
      docker run -d \\
        --name doccrm-falkordb \\
        --restart unless-stopped \\
        --security-opt no-new-privileges:true \\
        --env-file "\${tmp_falkor_env}" \\
        -p "127.0.0.1:\${FALKOR_PORT}:6379" \\
        -v doccrm_falkordb_data:/var/lib/falkordb/data \\
        --log-opt max-size=10m \\
        --log-opt max-file=3 \\
        falkordb/falkordb-server:v4.22.3 >/dev/null
      rm -f "\${tmp_falkor_env}"
    fi
    for _ in $(seq 1 25); do
      if docker exec -e REDISCLI_AUTH="\${FALKOR_PWD}" doccrm-falkordb redis-cli ping 2>/dev/null | grep -q "PONG"; then
        log_ok "FalkorDB 就绪 (127.0.0.1:\${FALKOR_PORT})"
        break
      fi
      sleep 1
    done
  else
    log_warn "服务器未找到 docker，跳过 FalkorDB 自动启动"
  fi
fi

# 3. 依赖连通性预检
check_tcp() {
  local name="$1" host="$2" port="$3"
  if node -e '
    const net = require("net");
    const s = net.createConnection({ host: process.argv[1], port: Number(process.argv[2]) });
    s.setTimeout(3000);
    s.on("connect", () => { s.destroy(); process.exit(0); });
    s.on("timeout", () => { s.destroy(); process.exit(1); });
    s.on("error", () => process.exit(1));
  ' "\${host}" "\${port}"; then
    log_ok "\${name} 连通正常 (\${host}:\${port})"
  else
    log_err "\${name} 无法连接 (\${host}:\${port})"
    exit 1
  fi
}

check_tcp "MySQL" "\${DB_HOST}" "\${DB_PORT}"
check_tcp "Redis" "\${REDIS_HOST}" "\${REDIS_PORT}"
check_tcp "FalkorDB" "\${FALKOR_HOST}" "\${FALKOR_PORT}"

# 4. 解压后端编译产物（仅覆盖 dist 与清单，保留 .env / var / .tools / node_modules）
log_info "更新后端编译产物到 \${BACKEND_DIR}..."
rm -rf "\${BACKEND_DIR}/packages/shared/dist" "\${BACKEND_DIR}/apps/api/dist"
tar -xzf "\${RELEASE_DIR}/doccrm-backend.tar.gz" -C "\${BACKEND_DIR}"

# 5. 隔离版 pnpm@9.15.9（不改动服务器全局 pnpm 11）+ 增量 Linux 生产依赖安装
LOCAL_PNPM_DIR="\${BACKEND_DIR}/.tools/pnpm9"
PNPM_BIN="\${LOCAL_PNPM_DIR}/node_modules/.bin/pnpm"
if [[ ! -x "\${PNPM_BIN}" ]]; then
  log_info "在 \${LOCAL_PNPM_DIR} 安装隔离版 pnpm@9.15.9（不影响全局 pnpm）..."
  mkdir -p "\${LOCAL_PNPM_DIR}"
  npm --prefix "\${LOCAL_PNPM_DIR}" install --no-save pnpm@9.15.9 >/dev/null
fi
export PATH="$(dirname "\${PNPM_BIN}"):\${PATH}"

cd "\${BACKEND_DIR}"
NEW_HASH="$(sha256sum package.json pnpm-lock.yaml apps/api/package.json packages/shared/package.json | sha256sum | awk '{print $1}')"
OLD_HASH=""
[[ -f "\${BACKEND_DIR}/.deps.sha256" ]] && OLD_HASH="$(cat "\${BACKEND_DIR}/.deps.sha256")"

if [[ "\${FORCE_DEPS}" == "true" || "\${NEW_HASH}" != "\${OLD_HASH}" || ! -d "\${BACKEND_DIR}/apps/api/node_modules" ]]; then
  log_info "安装 Linux 生产依赖 (含 Linux 原生 @node-rs/argon2)..."
  "\${PNPM_BIN}" install --prod --frozen-lockfile --filter @doccrm/api... --ignore-scripts
  echo "\${NEW_HASH}" > "\${BACKEND_DIR}/.deps.sha256"
  log_ok "Linux 生产依赖安装完成"
else
  log_ok "依赖锁文件未变更，跳过远程 pnpm install"
fi

# 6. 纯 Node 执行数据库迁移与幂等权限种子
cd "\${BACKEND_DIR}/apps/api"
log_info "执行数据库结构迁移 (Migration)..."
node node_modules/typeorm/cli.js migration:run -d dist/database/data-source.js

if [[ "\${SKIP_SEED}" != "true" ]]; then
  log_info "同步超管账号与 RBAC / CRM / 财务权限配置（幂等）..."
  node dist/database/seeds/seed-admin.js
  node dist/database/seeds/seed-rbac.js
  node dist/database/seeds/seed-crm.js
  node dist/database/seeds/seed-finance.js
fi

# 7. 同步前端静态产物到 1Panel 站点目录（保留 .well-known 与 .user.ini）
log_info "同步前端静态资源到 \${FRONTEND_DIR}..."
mkdir -p "\${RELEASE_DIR}/web" "\${FRONTEND_DIR}"
tar -xzf "\${RELEASE_DIR}/doccrm-frontend.tar.gz" -C "\${RELEASE_DIR}/web"
rsync -a --delete --exclude='.well-known' --exclude='.user.ini' "\${RELEASE_DIR}/web/" "\${FRONTEND_DIR}/"
chmod -R a+rX "\${FRONTEND_DIR}"
log_ok "前端静态资源同步完成"

# 8. 幂等更新 1Panel OpenResty 反向代理配置（屏蔽 /health 与 /api/docs，反代 /api/v1/ 到 5005）
if [[ "\${SKIP_NGINX}" != "true" && -f "\${OPENRESTY_CONF}" ]]; then
  log_info "检查并更新 OpenResty 反向代理配置 (\${OPENRESTY_CONF})..."
  CONF_BAK="\${OPENRESTY_CONF}.bak.$(date +%Y%m%d%H%M%S)"
  cp "\${OPENRESTY_CONF}" "\${CONF_BAK}"

  CHANGED="$(node -e '
    const fs = require("fs");
    const confPath = process.argv[1];
    const apiPort = process.argv[2];
    const begin = "    # BEGIN DOCCRM MANAGED PROXY";
    const end = "    # END DOCCRM MANAGED PROXY";
    const block = [
      begin,
      "    client_max_body_size 25m;",
      "    location ^~ /health {",
      "        default_type text/plain;",
      "        return 404 \\"Not Found\\\\n\\";",
      "    }",
      "    location ^~ /api/docs {",
      "        default_type text/plain;",
      "        return 404 \\"Not Found\\\\n\\";",
      "    }",
      "    location = /api-json {",
      "        default_type text/plain;",
      "        return 404 \\"Not Found\\\\n\\";",
      "    }",
      "    location ^~ /api/v1/ {",
      \`        proxy_pass http://127.0.0.1:\${apiPort};\`,
      "        proxy_http_version 1.1;",
      "        proxy_set_header Host $host;",
      "        proxy_set_header X-Real-IP $remote_addr;",
      "        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;",
      "        proxy_set_header X-Forwarded-Proto $scheme;",
      "        proxy_read_timeout 120s;",
      "        proxy_send_timeout 120s;",
      "    }",
      "    location = / {",
      "        try_files /website.html =404;",
      "    }",
      "    location = /docs {",
      "        try_files \\"/docs/DocCRM_产品技术文档.html\\" =404;",
      "    }",
      "    location = /docs/ {",
      "        return 301 /docs;",
      "    }",
      "    location / {",
      "        try_files $uri $uri/ /index.html;",
      "    }",
      end,
    ].join("\\n");

    const raw = fs.readFileSync(confPath, "utf8");
    const re = /    # BEGIN DOCCRM MANAGED PROXY[\\s\\S]*?    # END DOCCRM MANAGED PROXY/;
    let next;
    if (re.test(raw)) {
      next = raw.replace(re, block);
    } else {
      const idx = raw.lastIndexOf("}");
      if (idx === -1) throw new Error("OpenResty 配置文件缺少结束花括号");
      next = raw.slice(0, idx).replace(/\\s*$/, "\\n") + block + "\\n}\\n";
    }
    if (next === raw) {
      process.stdout.write("0");
    } else {
      fs.writeFileSync(confPath, next, "utf8");
      process.stdout.write("1");
    }
  ' "\${OPENRESTY_CONF}" "\${API_PORT}")"

  if [[ "\${CHANGED}" == "1" ]]; then
    OPENRESTY_CONTAINER="$(docker ps --format '{{.Names}}' | grep -i openresty | head -n 1 || true)"
    if [[ -n "\${OPENRESTY_CONTAINER}" ]]; then
      if docker exec "\${OPENRESTY_CONTAINER}" openresty -t >/dev/null 2>&1; then
        docker exec "\${OPENRESTY_CONTAINER}" openresty -s reload
        rm -f "\${CONF_BAK}"
        log_ok "OpenResty 配置校验通过并已重载 (\${OPENRESTY_CONTAINER})"
      else
        cp "\${CONF_BAK}" "\${OPENRESTY_CONF}"
        rm -f "\${CONF_BAK}"
        log_err "OpenResty 配置校验失败，已自动回滚原配置"
        exit 1
      fi
    else
      rm -f "\${CONF_BAK}"
      log_warn "未检测到 OpenResty 容器，请手动在 1Panel 重载 OpenResty"
    fi
  else
    rm -f "\${CONF_BAK}"
    log_ok "OpenResty 反向代理配置已是最新"
  fi
fi

# 9. PM2 启动或重启后端 API
log_info "通过 PM2 启动/重载 \${PM2_APP_NAME} (内部端口 \${API_PORT})..."
cd "\${BACKEND_DIR}/apps/api"
if pm2 describe "\${PM2_APP_NAME}" >/dev/null 2>&1; then
  NODE_ENV=production pm2 restart "\${PM2_APP_NAME}" --update-env
else
  NODE_ENV=production pm2 start dist/main.js --name "\${PM2_APP_NAME}" --cwd "\${BACKEND_DIR}/apps/api" --time
fi
pm2 save >/dev/null || true

log_info "等待本机内网就绪检查 (127.0.0.1:\${API_PORT})..."
ready=0
for _ in $(seq 1 25); do
  if curl -fsS "http://127.0.0.1:\${API_PORT}/health/ready" >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 1
done

if [[ "\${ready}" -ne 1 ]]; then
  log_err "\${PM2_APP_NAME} 启动未就绪，最近日志："
  pm2 logs "\${PM2_APP_NAME}" --lines 40 --nostream || true
  exit 1
fi

# 10. 公网路由与安全屏蔽抽检
HOME_CODE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 8 "\${SITE_ORIGIN}/" || echo 000)"
DOCS_CODE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 8 "\${SITE_ORIGIN}/api/docs" || echo 000)"
HEALTH_CODE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 8 "\${SITE_ORIGIN}/health/ready" || echo 000)"

log_ok "================ 线上部署完成 ================"
log_ok "站点首页 (\${SITE_ORIGIN}/): HTTP \${HOME_CODE}"
log_ok "Swagger 屏蔽 (\${SITE_ORIGIN}/api/docs): HTTP \${DOCS_CODE} (预期 404)"
log_ok "健康探针屏蔽 (\${SITE_ORIGIN}/health/ready): HTTP \${HEALTH_CODE} (预期 404)"
`;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { sshHostOverride, env: deployEnv } = resolveDeployEnv(opts.envFile);
  if (!opts.sshHostExplicit && sshHostOverride) {
    opts.sshHost = sshHostOverride;
  }

  assertCommand('pnpm');
  assertCommand('tar');
  assertCommand('ssh');
  assertCommand('scp');

  if (!opts.skipInstall) {
    logStep('同步本地 Monorepo 依赖 (pnpm install --frozen-lockfile)...');
    run('pnpm', ['install', '--frozen-lockfile']);
  }

  if (!opts.skipBuild) {
    logStep('本地编译 shared / api / web 生产产物 (VITE_API_BASE_URL=/api/v1)...');
    run('pnpm', ['build'], {
      env: { ...process.env, VITE_API_BASE_URL: '/api/v1' },
    });
  }

  for (const rel of [
    'packages/shared/dist/index.js',
    'apps/api/dist/main.js',
    'apps/api/dist/database/data-source.js',
    'apps/web/dist/index.html',
  ]) {
    if (!existsSync(join(REPO_ROOT, rel))) {
      throw new Error(`缺少构建产物: ${rel}，请去掉 --skip-build 重新构建`);
    }
  }

  const releaseId = new Date()
    .toISOString()
    .replace(/[-:T.Z]/g, '')
    .slice(0, 14);
  const localTmp = mkdtempSync(join(tmpdir(), `doccrm-deploy-${releaseId}-`));
  const backendTar = join(localTmp, 'doccrm-backend.tar.gz');
  const frontendTar = join(localTmp, 'doccrm-frontend.tar.gz');
  const configFile = join(localTmp, 'deploy-config.json');
  const remoteScriptFile = join(localTmp, 'remote-deploy.sh');
  const remoteDir = `/tmp/doccrm-release-${releaseId}`;

  try {
    logStep('打包最小编译产物（不含 node_modules、src 源码与本地 .env）...');
    const tarEnv = { ...process.env, COPYFILE_DISABLE: '1' };
    run(
      'tar',
      [
        '-czf',
        backendTar,
        'package.json',
        'pnpm-lock.yaml',
        'pnpm-workspace.yaml',
        '.npmrc',
        '.env.example',
        'packages/shared/package.json',
        'packages/shared/dist',
        'apps/api/package.json',
        'apps/api/dist',
        'apps/web/package.json',
      ],
      { env: tarEnv },
    );
    run('tar', ['-czf', frontendTar, '-C', 'apps/web/dist', '.'], { env: tarEnv });

    const backendMb = (statSync(backendTar).size / 1024 / 1024).toFixed(2);
    const frontendMb = (statSync(frontendTar).size / 1024 / 1024).toFixed(2);
    console.log(`  后端产物包: ${backendMb} MB | 前端产物包: ${frontendMb} MB`);

    const deployPayload = {
      domain: CONFIG.domain,
      siteOrigin: CONFIG.siteOrigin,
      backendDir: CONFIG.backendDir,
      frontendDir: CONFIG.frontendDir,
      dataDir: CONFIG.dataDir,
      openrestyConf: CONFIG.openrestyConf,
      pm2AppName: CONFIG.pm2AppName,
      env: deployEnv,
      flags: {
        skipSeed: opts.skipSeed,
        skipNginx: opts.skipNginx,
        skipFalkor: opts.skipFalkor,
        forceRemoteDeps: opts.forceRemoteDeps,
      },
    };
    writeFileSync(configFile, JSON.stringify(deployPayload, null, 2) + '\n', 'utf8');
    writeFileSync(remoteScriptFile, buildRemoteScript().replace(/\r\n/g, '\n'), 'utf8');

    logStep(`上传发布包到服务器 (${opts.sshHost})...`);
    run('ssh', ['-o', 'BatchMode=yes', opts.sshHost, `mkdir -p '${remoteDir}'`]);
    run('scp', [
      '-q',
      backendTar,
      frontendTar,
      configFile,
      remoteScriptFile,
      `${opts.sshHost}:${remoteDir}/`,
    ]);

    logStep('执行远端环境同步、Linux 依赖增量安装、迁移、OpenResty 配置与 PM2 重载...');
    run('ssh', [
      '-o',
      'BatchMode=yes',
      opts.sshHost,
      `bash '${remoteDir}/remote-deploy.sh' '${remoteDir}'`,
    ]);
  } finally {
    rmSync(localTmp, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  console.error(`\n[DEPLOY FAILED] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
