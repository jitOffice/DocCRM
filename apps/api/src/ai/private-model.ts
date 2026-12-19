import { ForbiddenException } from '@nestjs/common';
import { isIP } from 'node:net';

export class PrivateModelPolicyError extends ForbiddenException {}

const PERSONAL_PROVIDER_ENDPOINTS = {
  deepseek: { host: 'api.deepseek.com', path: '/v1' },
  kimi: { host: 'api.moonshot.cn', path: '/v1' },
  qwen: { host: 'dashscope.aliyuncs.com', path: '/compatible-mode/v1' },
} as const;

/**
 * Validate a fixed, vendor-owned HTTPS endpoint for an account's explicitly
 * consented cloud provider. No arbitrary host, port, credentials, query,
 * fragment, redirects, or custom path can be supplied by the browser.
 */
export function personalCloudModelUrl(providerCode: string, value: string): string {
  const definition = PERSONAL_PROVIDER_ENDPOINTS[providerCode as keyof typeof PERSONAL_PROVIDER_ENDPOINTS];
  if (!definition) throw new PrivateModelPolicyError('不支持的个人 AI 服务商');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new PrivateModelPolicyError('AI 服务商地址无效');
  }
  const path = url.pathname.replace(/\/+$/, '');
  if (
    url.protocol !== 'https:' ||
    url.hostname.toLowerCase() !== definition.host ||
    url.port ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    path !== definition.path
  ) {
    throw new PrivateModelPolicyError('个人云模型仅允许使用服务商官方 HTTPS 地址');
  }
  return url.origin + path;
}

/** Private/system model destinations remain local or private-network only. */
export function privateModelUrl(value: string): string {
  const url = new URL(value);
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const octets = host.split('.').map(Number);
  const privateV4 =
    isIP(host) === 4 &&
    (octets[0] === 10 ||
      octets[0] === 127 ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
      (octets[0] === 192 && octets[1] === 168));
  const privateV6 = isIP(host) === 6 && (host === '::1' || /^f[cd][0-9a-f]{2}:/.test(host));
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    (!privateV4 && !privateV6 && host !== 'localhost')
  )
    throw new PrivateModelPolicyError(
      '系统默认模型仅允许由本地或私有化模型处理，请配置内网 IP',
    );
  if (host === 'localhost') url.hostname = '127.0.0.1';
  return url.toString().replace(/\/+$/, '');
}
