import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  ConfirmPasswordResetDto,
  RequestPasswordResetDto,
  VerifyPasswordResetDto,
} from './dto/password-reset.dto';
import { RegisterDto } from './dto/register.dto';
import { EmailVerificationService } from './email-verification.service';
import { redactSensitiveData } from '../common/utils/redact';
describe('self password reset contracts and SMTP template', () => {
  it.each([
    'short',
    'x'.repeat(12),
    'x'.repeat(128),
    'x'.repeat(129),
    '你好世界你好世界你好世界',
    '😀'.repeat(12),
  ])('keeps the registration password rule: %s', async (password) => {
    const a = await validate(plainToInstance(RegisterDto, { password }));
    const b = await validate(plainToInstance(ConfirmPasswordResetDto, { newPassword: password }));
    expect(a.some((x) => x.property === 'password')).toBe(
      b.some((x) => x.property === 'newPassword'),
    );
  });
  it('normalizes email and validates the six-digit code', async () => {
    const a = plainToInstance(RequestPasswordResetDto, { email: ' Person@Example.com ' });
    expect(a.email).toBe('person@example.com');
    expect(await validate(a)).toHaveLength(0);
    expect(
      await validate(plainToInstance(VerifyPasswordResetDto, { email: a.email, code: '000001' })),
    ).toHaveLength(0);
    expect(
      (await validate(plainToInstance(VerifyPasswordResetDto, { email: a.email, code: '1e0000' })))
        .length,
    ).toBeGreaterThan(0);
  });
  it('uses the existing transport with DocCRM sender and a formal reset template', async () => {
    const sendMail = jest.fn().mockResolvedValue({ messageId: 'test' });
    const service = new EmailVerificationService(
      { getOrThrow: () => 'sender@example.com' } as never,
      {} as never,
      { sendMail } as never,
      { warn: jest.fn() } as never,
    );
    await service.sendPasswordResetCode('person@example.com', '012345');
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: { name: 'DocCRM', address: 'sender@example.com' },
        to: 'person@example.com',
        subject: 'DocCRM 账号密码重置',
        html: expect.stringContaining('012345'),
      }),
    );
    expect(sendMail.mock.calls[0][0].html).toContain('10 分钟');
    expect(sendMail.mock.calls[0][0].html).toContain('请勿向他人泄露');
  });
  it('redacts reset credentials, passwords and verification code fields', () => {
    const result = redactSensitiveData({
      resetToken: 'a',
      newPassword: 'b',
      passwordHash: 'c',
      verificationCode: 'd',
      code: 'e',
      codeHash: 'f',
    });
    expect(Object.values(result as object)).toEqual(Array(6).fill('[REDACTED]'));
  });
});
