import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RegisterDto } from './register.dto';

const validPayload = {
  email: 'zhangsan@example.com',
  password: 'strong-password-12',
  verificationCode: '123456',
  invitationCode: 'enterprise-invite',
  fingerprint: 'a'.repeat(32),
};

async function validateRegistration(payload: Record<string, unknown>) {
  const dto = plainToInstance(RegisterDto, payload);
  return validate(dto, { whitelist: true, forbidNonWhitelisted: true });
}

describe('RegisterDto', () => {
  it('accepts a registration without requesting the applicant name', async () => {
    const errors = await validateRegistration(validPayload);
    expect(errors).toHaveLength(0);
  });

  it.each([
    'not-an-email',
    'user@',
    '@example.com',
    'user@example',
    'user@example..com',
    'user..name@example.com',
  ])('rejects malformed registration email: %s', async (email) => {
    const errors = await validateRegistration({ ...validPayload, email });
    expect(errors.map((error) => error.property)).toContain('email');
  });

  it.each(['12345', '1234567', 'abcdef', '12 456'])(
    'rejects malformed email verification code: %s',
    async (verificationCode) => {
      const errors = await validateRegistration({ ...validPayload, verificationCode });
      expect(errors.map((error) => error.property)).toContain('verificationCode');
    },
  );

  it('rejects the removed displayName registration field', async () => {
    const errors = await validateRegistration({ ...validPayload, displayName: '张三' });
    expect(errors.map((error) => error.property)).toContain('displayName');
  });

  it('normalizes the email before validation', async () => {
    const dto = plainToInstance(RegisterDto, {
      ...validPayload,
      email: '  ZHANGSAN@EXAMPLE.COM  ',
    });

    expect(dto.email).toBe('zhangsan@example.com');
    expect(await validate(dto)).toHaveLength(0);
  });
});
