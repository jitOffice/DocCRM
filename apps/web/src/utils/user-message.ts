import { humanizeValidationMessage } from './validation-message';

/** Keep actionable business feedback; technical details belong in development logs. */
export function toUserMessage(cause: unknown, fallback = '操作暂未完成，请稍后重试'): string {
  const message = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : '';
  const humanized = humanizeValidationMessage(message);
  if (humanized) return humanized;
  if (
    message &&
    message.length <= 500 &&
    /[\u3400-\u9fff]/u.test(message) &&
    !/AxiosError|ticket invalid|JWT error|document permission denied|\b(?:401|403|500)\b|TypeError|ReferenceError|SyntaxError|Prisma|QueryFailedError|SQLSTATE|\bSELECT\b|\bINSERT\b|\bUPDATE\s+\w+\s+SET\b|Internal Server Error|\bstack\b|\bat\s+\w+.*:\d+|\/(?:api|src|node_modules)\/|[A-Z]:\\/i.test(
      message,
    )
  )
    return message;
  if (import.meta.env.DEV && message) console.error('Request or UI operation failed:', message);
  return fallback;
}

export function requestFailureMessage(message: unknown, status: number): string {
  const fallback =
    status === 0
      ? '网络连接失败，请检查网络后重试'
      : status === 400
        ? '\u8bf7\u6c42\u53c2\u6570\u4e0d\u7b26\u5408\u8981\u6c42\uff0c\u8bf7\u68c0\u67e5\u540e\u91cd\u8bd5'
        : status === 401
          ? '登录状态已失效，请重新登录'
          : status === 403
            ? '当前账号没有此操作权限，请联系管理员'
            : status === 404
              ? '记录不存在或当前不可访问'
              : status === 409
                ? '记录已发生变化，请刷新后重试'
                : status === 429
                  ? '操作过于频繁，请稍后重试'
                  : status >= 500
                    ? '服务暂时不可用，请稍后重试或联系管理员'
                    : '操作未完成，请核对输入后重试';
  return toUserMessage(message, fallback);
}
