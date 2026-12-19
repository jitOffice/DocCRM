import * as typeorm from 'typeorm';

const SENSITIVE_KEY_PATTERN =
  /(password|passwd|pwd|secret|token|authorization|cookie|credential|verification[-_]?code|code[-_]?hash|^code$|api[-_]?key)/i;
const MAX_DEPTH = 8;

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) {
    return '[MAX_DEPTH]';
  }

  if (value === null || value === undefined) {
    return value;
  }

  if (value instanceof typeorm.QueryFailedError) {
    return {
      name: value.name,
      message: value.message,
      code: (value.driverError as { code?: string } | undefined)?.code,
    };
  }

  if (value instanceof Date) {
    return value;
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      stack: value.stack,
    };
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveData(item, depth + 1));
  }

  if (typeof value === 'object') {
    const source = value as Record<PropertyKey, unknown>;
    const result: Record<PropertyKey, unknown> = {};

    for (const key of Reflect.ownKeys(source)) {
      const item = source[key];
      result[key] =
        typeof key === 'string' && SENSITIVE_KEY_PATTERN.test(key)
          ? '[REDACTED]'
          : redactSensitiveData(item, depth + 1);
    }

    return result;
  }

  return value;
}
