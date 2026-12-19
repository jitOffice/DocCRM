import { createHash, createHmac, randomInt } from 'node:crypto';
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  ServiceUnavailableException,
  type LoggerService,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import type { Transporter } from 'nodemailer';
import type { SendEmailVerificationResponse } from '@doccrm/shared';
import { RedisService } from '../redis/redis.module';

export const SMTP_TRANSPORT = Symbol('SMTP_TRANSPORT');

const CODE_TTL_SECONDS = 10 * 60;
const RESEND_COOLDOWN_SECONDS = 60;
const MAX_VERIFY_ATTEMPTS = 5;

@Injectable()
export class EmailVerificationService {
  constructor(
    private readonly config: ConfigService,
    private readonly redis: RedisService,
    @Inject(SMTP_TRANSPORT) private readonly transport: Transporter | null,
    @Inject(WINSTON_MODULE_NEST_PROVIDER)
    private readonly logger: LoggerService,
  ) {}

  async sendCode(email: string, ip: string): Promise<SendEmailVerificationResponse> {
    if (!this.transport) {
      throw new ServiceUnavailableException('邮箱验证码服务尚未配置，请联系管理员');
    }

    const normalizedEmail = email.trim().toLowerCase();
    const emailHash = this.hashEmail(normalizedEmail);
    const ipHash = createHash('sha256')
      .update(ip || 'unknown')
      .digest('hex');
    const code = randomInt(100000, 1000000).toString();
    const codeHash = this.hashCode(normalizedEmail, code);

    let reservation: 'issued' | 'cooldown' | 'rate_limited';
    try {
      reservation = await this.redis.issueEmailVerificationCode(
        emailHash,
        ipHash,
        codeHash,
        CODE_TTL_SECONDS,
        RESEND_COOLDOWN_SECONDS,
        15 * 60,
        10,
      );
    } catch (error) {
      this.logger.warn(
        {
          message: 'Email verification storage is unavailable',
          errorType: error instanceof Error ? error.name : 'UnknownError',
        },
        'EmailVerificationService',
      );
      throw new ServiceUnavailableException('邮箱验证码服务暂不可用，请稍后重试');
    }

    if (reservation === 'cooldown') {
      throw new HttpException('验证码已发送，请 60 秒后再试', HttpStatus.TOO_MANY_REQUESTS);
    }
    if (reservation === 'rate_limited') {
      throw new HttpException('验证码请求过于频繁，请 15 分钟后再试', HttpStatus.TOO_MANY_REQUESTS);
    }

    const appName = this.config.get<string>('smtp.appName', 'DocCRM');
    const safeAppName = this.escapeHtml(appName);
    const fromName = this.config.get<string>('smtp.fromName', 'DocCRM');
    const senderEmail = this.config.getOrThrow<string>('smtp.email');

    try {
      await this.transport.sendMail({
        from: { name: fromName, address: senderEmail },
        to: normalizedEmail,
        subject: appName + '邮箱验证码',
        text: '你的' + appName + '邮箱验证码是：' + code + '。验证码10分钟内有效，请勿向他人透露。',
        html: [
          '<div style="font-family:Arial,Microsoft YaHei,sans-serif;color:#1f2937;line-height:1.8">',
          '<h2 style="color:#1769e0">' + safeAppName + '邮箱验证</h2>',
          '<p>你好，你正在注册账号，请使用以下验证码完成邮箱验证：</p>',
          '<p style="font-size:30px;font-weight:700;letter-spacing:8px;color:#1769e0">' +
            code +
            '</p>',
          '<p>验证码有效期为 <strong>10 分钟</strong>，请勿向他人透露。</p>',
          '<p style="color:#6b7280;font-size:12px">如果这不是你本人的操作，请忽略此邮件。</p>',
          '</div>',
        ].join(''),
      });
    } catch (error) {
      try {
        await this.redis.clearEmailVerificationCode(emailHash);
      } catch (clearError) {
        this.logger.warn(
          {
            message: 'Unable to clear an unsent email verification code',
            errorType: clearError instanceof Error ? clearError.name : 'UnknownError',
          },
          'EmailVerificationService',
        );
      }
      this.logger.warn(
        {
          message: 'Email verification delivery failed',
          errorType: error instanceof Error ? error.name : 'UnknownError',
        },
        'EmailVerificationService',
      );
      throw new ServiceUnavailableException('验证码发送失败，请检查邮箱服务配置后重试');
    }

    return {
      sent: true,
      expiresInSeconds: CODE_TTL_SECONDS,
      resendAfterSeconds: RESEND_COOLDOWN_SECONDS,
    };
  }

  async sendPasswordResetCode(email: string, code: string): Promise<void> {
    if (!this.transport) throw new ServiceUnavailableException('邮箱验证码服务尚未配置，请联系管理员');
    await this.transport.sendMail({
      from: { name: 'DocCRM', address: this.config.getOrThrow<string>('smtp.email') },
      to: email,
      subject: 'DocCRM 账号密码重置',
      text: '你正在重置 DocCRM 账号密码。验证码：' + code + '，10 分钟内有效。请勿向他人泄露验证码。非本人操作请忽略此邮件。',
      html: '<div style="font-family:Arial,Microsoft YaHei,sans-serif;color:#1f2937;line-height:1.8">' +
        '<h2 style="color:#1769E0">DocCRM 账号密码重置</h2><p>请使用以下验证码验证邮箱：</p>' +
        '<p style="font-size:30px;font-weight:700;letter-spacing:8px;color:#1769E0">' + code + '</p>' +
        '<p>验证码有效期为 <strong>10 分钟</strong>。请勿向他人泄露验证码。</p>' +
        '<p style="color:#6b7280;font-size:12px">如非本人操作，请忽略此邮件。</p></div>',
    });
  }

  async verifyCode(email: string, code: string): Promise<void> {
    const normalizedEmail = email.trim().toLowerCase();
    const result = await this.checkStoredCode(
      () =>
        this.redis.consumeEmailVerificationCode(
          this.hashEmail(normalizedEmail),
          this.hashCode(normalizedEmail, code),
          CODE_TTL_SECONDS,
          MAX_VERIFY_ATTEMPTS,
        ),
      'Email verification storage is unavailable during validation',
    );
    this.assertCodeResult(result);
  }

  async checkCode(email: string, code: string): Promise<void> {
    const normalizedEmail = email.trim().toLowerCase();
    const result = await this.checkStoredCode(
      () =>
        this.redis.checkEmailVerificationCode(
          this.hashEmail(normalizedEmail),
          this.hashCode(normalizedEmail, code),
          CODE_TTL_SECONDS,
          MAX_VERIFY_ATTEMPTS,
        ),
      'Email verification storage is unavailable during validation',
    );
    this.assertCodeResult(result);
  }

  private async checkStoredCode(
    check: () => Promise<'verified' | 'invalid' | 'expired' | 'locked'>,
    unavailableMessage: string,
  ): Promise<'verified' | 'invalid' | 'expired' | 'locked'> {
    try {
      return await check();
    } catch (error) {
      this.logger.warn(
        {
          message: unavailableMessage,
          errorType: error instanceof Error ? error.name : 'UnknownError',
        },
        'EmailVerificationService',
      );
      throw new ServiceUnavailableException('邮箱验证暂不可用，请稍后重试');
    }
  }

  private assertCodeResult(result: 'verified' | 'invalid' | 'expired' | 'locked'): void {
    if (result === 'verified') return;
    if (result === 'locked') {
      throw new BadRequestException('验证码错误次数过多，请重新获取验证码');
    }
    if (result === 'expired') {
      throw new BadRequestException('邮箱验证码已过期或尚未发送，请重新获取');
    }
    throw new BadRequestException('邮箱验证码不正确，请检查后重试');
  }

  private hashEmail(email: string): string {
    return createHash('sha256').update(email).digest('hex');
  }

  private hashCode(email: string, code: string): string {
    return createHmac('sha256', this.config.getOrThrow<string>('auth.refreshPepper'))
      .update('doccrm-email-verification:' + email + ':' + code)
      .digest('hex');
  }

  private escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (character) => {
      const entities: Record<string, string> = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      };
      return entities[character];
    });
  }
}
