import { HttpStatus, ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { LoggerService } from '@nestjs/common';
import type { Transporter } from 'nodemailer';
import { EmailVerificationService } from './email-verification.service';

describe('EmailVerificationService', () => {
  const configValues: Record<string, string> = {
    'smtp.appName': 'DocCRM',
    'smtp.fromName': 'DocCRM',
    'smtp.email': 'lowcode@turntip.cn',
    'auth.refreshPepper': 'test-refresh-pepper-that-is-long-enough-123',
  };

  let service: EmailVerificationService;
  let sendMail: jest.Mock;
  let issueCode: jest.Mock;
  let consumeCode: jest.Mock;
  let peekCode: jest.Mock;
  let clearCode: jest.Mock;
  let warn: jest.Mock;

  beforeEach(() => {
    sendMail = jest.fn().mockResolvedValue({ messageId: 'test-message-id' });
    issueCode = jest.fn().mockResolvedValue('issued');
    consumeCode = jest.fn().mockResolvedValue('verified');
    peekCode = jest.fn().mockResolvedValue('verified');
    clearCode = jest.fn().mockResolvedValue(undefined);
    warn = jest.fn();

    const config = {
      get: jest.fn((key: string, fallback?: string) => configValues[key] ?? fallback),
      getOrThrow: jest.fn((key: string) => {
        const value = configValues[key];
        if (!value) throw new Error('Missing test config: ' + key);
        return value;
      }),
    } as unknown as ConfigService;
    const redis = {
      issueEmailVerificationCode: issueCode,
      consumeEmailVerificationCode: consumeCode,
      checkEmailVerificationCode: peekCode,
      clearEmailVerificationCode: clearCode,
    };
    const logger = { warn } as unknown as LoggerService;

    service = new EmailVerificationService(
      config,
      redis as never,
      { sendMail } as unknown as Transporter,
      logger,
    );
  });

  it('sends a six-digit code to the normalized email and verifies it once', async () => {
    const result = await service.sendCode('  Person@Example.com ', '127.0.0.1');

    expect(result).toEqual({
      sent: true,
      expiresInSeconds: 600,
      resendAfterSeconds: 60,
    });
    expect(issueCode).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      expect.any(String),
      600,
      60,
      900,
      10,
    );

    const message = sendMail.mock.calls[0][0] as { to: string; text: string; html: string };
    expect(message.to).toBe('person@example.com');
    expect(message.text).toContain('DocCRM邮箱验证码');
    const code = message.text.match(/验证码是：(\d{6})/)?.[1];
    expect(code).toMatch(/^\d{6}$/);
    expect(message.html).toContain(code);

    await service.verifyCode('PERSON@example.com', code!);
    expect(consumeCode).toHaveBeenCalledWith(expect.any(String), expect.any(String), 600, 5);
    expect(consumeCode.mock.calls[0][1]).not.toBe(code);
  });

  it('blocks resend attempts during the cooldown', async () => {
    issueCode.mockResolvedValue('cooldown');

    await expect(service.sendCode('person@example.com', '127.0.0.1')).rejects.toMatchObject({
      status: HttpStatus.TOO_MANY_REQUESTS,
    });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('blocks excessive requests from the same IP', async () => {
    issueCode.mockResolvedValue('rate_limited');

    await expect(service.sendCode('person@example.com', '127.0.0.1')).rejects.toMatchObject({
      status: HttpStatus.TOO_MANY_REQUESTS,
    });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('clears the reserved code and returns a safe error when SMTP delivery fails', async () => {
    sendMail.mockRejectedValue(new Error('SMTP credentials rejected'));

    await expect(service.sendCode('person@example.com', '127.0.0.1')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(clearCode).toHaveBeenCalledWith(expect.any(String));
    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toContain('SMTP credentials rejected');
  });

  it('fails closed when SMTP is not configured', async () => {
    const config = {
      get: jest.fn((key: string, fallback?: string) => configValues[key] ?? fallback),
      getOrThrow: jest.fn((key: string) => configValues[key]),
    } as unknown as ConfigService;
    const redis = {
      issueEmailVerificationCode: issueCode,
      consumeEmailVerificationCode: consumeCode,
      checkEmailVerificationCode: peekCode,
      clearEmailVerificationCode: clearCode,
    };

    const unconfigured = new EmailVerificationService(config, redis as never, null, {
      warn,
    } as unknown as LoggerService);

    await expect(unconfigured.sendCode('person@example.com', '127.0.0.1')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(issueCode).not.toHaveBeenCalled();
  });

  it('rejects a code locked after five incorrect attempts', async () => {
    consumeCode.mockResolvedValue('locked');
    await expect(service.verifyCode('person@example.com', '123456')).rejects.toThrow(
      '错误次数过多',
    );
  });

  it('checks mailbox ownership without consuming the one-time code', async () => {
    await service.checkCode('PERSON@example.com', '123456');

    expect(peekCode).toHaveBeenCalledWith(expect.any(String), expect.any(String), 600, 5);
    expect(consumeCode).not.toHaveBeenCalled();
  });

  it('returns a readable error when verification storage fails', async () => {
    consumeCode.mockRejectedValue(new Error('redis unavailable'));
    await expect(service.verifyCode('person@example.com', '123456')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('rejects expired and incorrect verification codes', async () => {
    consumeCode.mockResolvedValueOnce('expired').mockResolvedValueOnce('invalid');

    await expect(service.verifyCode('person@example.com', '123456')).rejects.toThrow(
      '邮箱验证码已过期',
    );
    await expect(service.verifyCode('person@example.com', '123456')).rejects.toThrow(
      '邮箱验证码不正确',
    );
  });
});
