export interface JitwordConfiguration {
  enabled: boolean;
  apiBaseUrl: string;
  editorUrl: string;
  sdkUrl: string;
  tenantKey: string;
  providerKey: string;
  clientSecret: string;
  allowedOrigins: string[];
  timeoutMs: number;
  ticketTtlSeconds: number;
  sessionTtlSeconds: number;
}
const missingNames = [
  'JITWORD_TENANT_KEY',
  'JITWORD_PROVIDER_KEY',
  'JITWORD_CLIENT_SECRET',
] as const;

function isPrivateIpv4Address(hostname: string): boolean {
  const parts = hostname.split('.');
  if (parts.length !== 4 || parts.some((part) => !/^(0|[1-9]\d{0,2})$/.test(part))) return false;

  const octets = parts.map(Number);
  if (octets.some((octet) => octet < 0 || octet > 255)) return false;
  const [first, second] = octets;
  return (
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168)
  );
}
export function readJitwordConfiguration(
  env: Record<string, string | undefined>,
): JitwordConfiguration {
  const exposedSecrets = Object.keys(env).filter((key) =>
    /^VITE_.*JITWORD.*(SECRET|TOKEN|PASSWORD)/i.test(key),
  );
  if (exposedSecrets.length)
    throw new Error('JitWord 配置错误：禁止使用前端环境变量保存文档服务密钥');
  for (const key of missingNames) {
    const value = env[key]?.trim();
    if (
      value &&
      (/^(your[-_]|change[-_]me|<|请填写)/i.test(value) ||
        [...value].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127))
    )
      throw new Error('JitWord 配置错误：请为 ' + key + ' 填写有效凭据');
  }
  if (env.JITWORD_ENABLED !== undefined && !['true', 'false'].includes(env.JITWORD_ENABLED))
    throw new Error('JitWord 配置错误：JITWORD_ENABLED');
  const enabled = env.JITWORD_ENABLED === 'true';
  if (enabled) {
    const missing = missingNames.filter((k) => !env[k]?.trim());
    if (missing.length) throw new Error('JitWord 缺少配置：' + missing.join(', '));
  }
  if (env.JITWORD_SDK_CHANNEL && env.JITWORD_SDK_CHANNEL !== 'v1')
    throw new Error('JitWord 仅允许 SDK v1 稳定通道');
  const url = (key: string, fallback: string, originOnly = false) => {
    let u: URL;
    try {
      u = new URL(env[key] || fallback);
    } catch {
      throw new Error('JitWord 配置错误：' + key);
    }
    if (
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      !['https:', 'http:'].includes(u.protocol) ||
      (u.protocol === 'http:' && !['127.0.0.1', 'localhost'].includes(u.hostname)) ||
      (originOnly && u.pathname !== '/')
    )
      throw new Error('JitWord 配置错误：' + key);
    return originOnly ? u.origin : u.toString().replace(/\/$/, '');
  };
  const editorUrl = url('JITWORD_EDITOR_URL', 'https://inner.jitword.com/px-editor');
  const integer = (key: string, fallback: number, min: number, max: number) => {
    const raw = env[key] ?? String(fallback),
      value = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isInteger(value) || value < min || value > max)
      throw new Error('JitWord 配置错误：' + key);
    return value;
  };
  const crmOrigins = (env.CORS_ORIGINS || 'http://127.0.0.1:5173,http://localhost:5173')
    .split(',')
    .map((v) => v.trim());
  const validatedOrigins = (env.JITWORD_ALLOWED_ORIGINS || crmOrigins.join(','))
    .split(',')
    .filter(Boolean)
    .map((value) => {
      let u: URL;
      try {
        u = new URL(value.trim());
      } catch {
        throw new Error('JitWord 配置错误：JITWORD_ALLOWED_ORIGINS');
      }
      const isLoopbackHttp =
        u.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(u.hostname);
      const isDevelopmentLanHttp =
        env.NODE_ENV === 'development' &&
        u.protocol === 'http:' &&
        isPrivateIpv4Address(u.hostname);
      if (
        !['https:', 'http:'].includes(u.protocol) ||
        (u.protocol === 'http:' && !isLoopbackHttp && !isDevelopmentLanHttp) ||
        u.origin !== value.trim().replace(/\/$/, '') ||
        u.username ||
        u.password ||
        !crmOrigins.includes(u.origin)
      )
        throw new Error('JitWord 来源必须是 CRM 白名单内的精确来源');
      return u.origin;
    });
  if (!validatedOrigins.length) throw new Error('JitWord 配置错误：至少需要一个明确的访问来源');
  return {
    enabled,
    apiBaseUrl: url('JITWORD_API_BASE_URL', 'https://inner.jitword.com/api/v1'),
    editorUrl,
    sdkUrl: editorUrl + '/iframe-sdk/v1/loader.js',
    tenantKey: env.JITWORD_TENANT_KEY?.trim() || '',
    providerKey: env.JITWORD_PROVIDER_KEY?.trim() || '',
    clientSecret: env.JITWORD_CLIENT_SECRET?.trim() || '',
    allowedOrigins: validatedOrigins,
    timeoutMs: integer('JITWORD_TIMEOUT_MS', 10000, 1000, 30000),
    ticketTtlSeconds: integer('JITWORD_TICKET_TTL_SECONDS', 60, 60, 300),
    sessionTtlSeconds: integer('JITWORD_SESSION_TTL_SECONDS', 900, 300, 86400),
  };
}
export function missingJitwordCredentials(c: JitwordConfiguration): string[] {
  return [
    ['JITWORD_TENANT_KEY', c.tenantKey],
    ['JITWORD_PROVIDER_KEY', c.providerKey],
    ['JITWORD_CLIENT_SECRET', c.clientSecret],
  ]
    .filter(([, v]) => !v)
    .map(([name]) => name);
}
