import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { LoginDto } from './login.dto';

async function validateLogin(payload: Record<string, unknown>) {
  const dto = plainToInstance(LoginDto, payload);
  return validate(dto, { whitelist: true, forbidNonWhitelisted: true });
}

describe('LoginDto', () => {
  it('accepts a valid email and password', async () => {
    const errors = await validateLogin({
      email: 'admin@doccrm.com',
      password: 'strong-password',
    });

    expect(errors).toHaveLength(0);
  });

  it('normalizes email casing and whitespace', async () => {
    const dto = plainToInstance(LoginDto, {
      email: '  ADMIN@DOCCRM.COM ',
      password: 'strong-password',
    });

    expect(dto.email).toBe('admin@doccrm.com');
  });

  it('rejects invalid email, short password and unknown fields', async () => {
    const errors = await validateLogin({
      email: 'not-an-email',
      password: 'short',
      role: 'admin',
    });

    const properties = errors.map((error) => error.property);
    expect(properties).toContain('email');
    expect(properties).toContain('password');
    expect(properties).toContain('role');
  });
});
