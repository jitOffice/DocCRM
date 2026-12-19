import { describe, expect, it } from 'vitest';
import { isValidEmailAddress } from '@/utils/email-validation';

describe('isValidEmailAddress', () => {
  it.each(['user@example.com', 'first.last+crm@sub.example.co', '张三@示例.公司'])(
    'accepts a well-formed address: %s',
    (email) => {
      expect(isValidEmailAddress(email)).toBe(true);
    },
  );

  it.each([
    'not-an-email',
    'user@',
    '@example.com',
    'user@example',
    'user@.com',
    'user@example..com',
    'user..name@example.com',
    'user name@example.com',
    'user@-example.com',
    'user@example-.com',
    'user@example.c',
    `${'a'.repeat(65)}@example.com`,
  ])('rejects an invalid address: %s', (email) => {
    expect(isValidEmailAddress(email)).toBe(false);
  });

  it('trims surrounding whitespace but still validates the address', () => {
    expect(isValidEmailAddress('  user@example.com  ')).toBe(true);
    expect(isValidEmailAddress('  not-an-email  ')).toBe(false);
  });
});
