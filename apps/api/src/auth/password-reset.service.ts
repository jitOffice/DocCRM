import { assertResetPassword } from '../users/password-rules';
import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  InternalServerErrorException,
  type LoggerService,
  type OnModuleInit,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isEmail } from 'class-validator';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import { DataSource, IsNull, type EntityManager } from 'typeorm';
import { PasswordResetEntity } from '../database/entities/password-reset.entity';
import { UserEntity } from '../database/entities/user.entity';
import { AuditService } from '../logging/audit.service';
import { PasswordResetCredentialsService } from '../rbac/password-reset-credentials.service';
import { PasswordService } from '../users/password.service';
import { EmailVerificationService } from './email-verification.service';
import type { RequestMeta } from './auth.service';

const NOTICE = '如果该邮箱对应可找回的账号，我们已发送验证码，请查收邮箱。';
const INVALID = '邮箱验证码不正确，请检查后重试';
const EXPIRED = '验证码已过期或已使用，请重新获取';
const LOCKED = '验证码错误次数过多，请重新获取验证码';
const TOKEN_INVALID = '重置凭证无效、已过期或已使用，请重新获取验证码';

@Injectable()
export class PasswordResetService implements OnModuleInit, OnModuleDestroy {
  private cleanupTimer?: NodeJS.Timeout;
  constructor(
    private readonly db: DataSource,
    private readonly config: ConfigService,
    private readonly mail: EmailVerificationService,
    private readonly passwords: PasswordService,
    private readonly credentials: PasswordResetCredentialsService,
    private readonly audit: AuditService,
    @Inject(WINSTON_MODULE_NEST_PROVIDER) private readonly logger: LoggerService,
  ) {}

  onModuleInit(): void {
    this.cleanupTimer = setInterval(
      () => {
        void this.cleanupExpired().catch(() => {
          this.logger.warn(
            { message: 'Password reset expiry cleanup failed' },
            'PasswordResetService',
          );
        });
      },
      60 * 60 * 1000,
    );
    this.cleanupTimer.unref();
  }
  onModuleDestroy(): void {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
  }

  async cleanupExpired(): Promise<void> {
    await this.db.query(
      'DELETE FROM sys_password_reset WHERE expires_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 DAY) LIMIT 1000',
    );
    await this.db.query(
      'DELETE FROM sys_password_reset_rate WHERE window_start < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 1 DAY) LIMIT 1000',
    );
  }

  async request(email: string, ip: string) {
    email = this.normalize(email);
    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const emailHash = this.digest('email', email);
    const codeHash = this.digest('code', email + ':' + code);
    const recipient = await this.safe(async () =>
      this.db.transaction(async (manager) => {
        await this.reserve(manager, emailHash, this.digest('ip', ip || 'unknown'));
        // ACTIVE, non-deleted accounts are eligible; ownership is proved by receipt of mail.
        const user = await manager
          .getRepository(UserEntity)
          .findOneBy({ email, status: 'ACTIVE', deletedAt: IsNull() });
        const issuedAt = new Date();
        await manager.getRepository(PasswordResetEntity).upsert(
          {
            emailHash,
            userId: user?.id ?? null,
            authVersion: user?.authVersion ?? null,
            codeHash,
            createdAt: issuedAt,
            expiresAt: new Date(issuedAt.getTime() + 600_000),
            attempts: 0,
            verifiedAt: null,
            resetTokenHash: null,
            tokenExpiresAt: null,
            usedAt: null,
          },
          ['emailHash'],
        );
        return user ? email : null;
      }),
    );
    // The response does not wait for account-dependent SMTP work or expose delivery errors.
    if (recipient) void this.deliver(recipient, code, emailHash, codeHash);
    return { message: NOTICE, expiresInSeconds: 600, resendAfterSeconds: 60 };
  }

  private async deliver(
    email: string,
    code: string,
    emailHash: string,
    codeHash: string,
  ): Promise<void> {
    try {
      await this.mail.sendPasswordResetCode(email, code);
    } catch (error) {
      this.logger.warn(
        {
          message: 'Password reset email delivery failed',
          emailHash,
          errorType: error instanceof Error ? error.name : 'UnknownError',
          // Allow-list diagnostic fields; SMTP errors can include message contents or credentials.
          smtpCode: this.smtpCode(error),
        },
        'PasswordResetService',
      );
      try {
        await this.db
          .getRepository(PasswordResetEntity)
          .update({ emailHash, codeHash }, { codeHash: null });
      } catch {
        this.logger.warn(
          { message: 'Unsent password reset code cleanup failed' },
          'PasswordResetService',
        );
      }
    }
  }
  private smtpCode(error: unknown): string | null {
    const code = (error as { code?: unknown } | null)?.code;
    return typeof code === 'string' && /^[A-Z0-9_]{1,32}$/.test(code) ? code : null;
  }

  async verify(email: string, code: string) {
    email = this.normalize(email);
    if (typeof code !== 'string' || !/^\d{6}$/.test(code))
      throw new BadRequestException('请输入 6 位邮箱验证码');
    const resetToken = randomBytes(32).toString('base64url');
    const error = await this.safe(async () =>
      this.db.transaction(async (manager) => {
        const repo = manager.getRepository(PasswordResetEntity);
        const row = await repo.findOne({
          where: { emailHash: this.digest('email', email) },
          lock: { mode: 'pessimistic_write' },
        });
        if (!row || row.verifiedAt || row.usedAt || row.expiresAt.getTime() <= Date.now())
          return EXPIRED;
        if (row.attempts >= 5) return LOCKED;
        const expected = this.digest('code', email + ':' + code);
        if (
          !row.codeHash ||
          !timingSafeEqual(Buffer.from(row.codeHash), Buffer.from(expected)) ||
          !row.userId
        ) {
          row.attempts += 1;
          if (row.attempts >= 5) row.codeHash = null;
          await repo.save(row);
          return row.attempts >= 5 ? LOCKED : INVALID;
        }
        row.codeHash = null;
        row.verifiedAt = new Date();
        row.resetTokenHash = this.digest('token', resetToken);
        row.tokenExpiresAt = new Date(row.verifiedAt.getTime() + 300_000);
        await repo.save(row);
        return null;
      }),
    );
    // Failed attempts must commit before an HTTP error is raised.
    if (error) throw new BadRequestException(error);
    return { resetToken, expiresInSeconds: 300 };
  }

  async confirm(resetToken: string, newPassword: string, meta: RequestMeta) {
    if (typeof resetToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(resetToken))
      throw new BadRequestException(TOKEN_INVALID);
    assertResetPassword(newPassword);
    const tokenHash = this.digest('token', resetToken);
    // Reject random tokens before performing the expensive Argon2 operation.
    const candidate = await this.safe(() =>
      this.db.getRepository(PasswordResetEntity).findOneBy({ resetTokenHash: tokenHash }),
    );
    if (
      !candidate ||
      candidate.usedAt ||
      !candidate.tokenExpiresAt ||
      candidate.tokenExpiresAt.getTime() <= Date.now()
    )
      throw new BadRequestException(TOKEN_INVALID);
    const passwordHash = await this.safe(() => this.passwords.hash(newPassword));
    const userId = await this.safe(() =>
      this.db.transaction(async (manager) => {
        const repo = manager.getRepository(PasswordResetEntity);
        const row = await repo.findOne({
          where: { resetTokenHash: tokenHash },
          lock: { mode: 'pessimistic_write' },
        });
        if (
          !row ||
          !row.userId ||
          !row.verifiedAt ||
          row.usedAt ||
          !row.tokenExpiresAt ||
          row.tokenExpiresAt.getTime() <= Date.now()
        )
          throw new BadRequestException(TOKEN_INVALID);
        const user = await manager.getRepository(UserEntity).findOne({
          where: { id: row.userId, status: 'ACTIVE', deletedAt: IsNull() },
          lock: { mode: 'pessimistic_write' },
        });
        if (
          !user ||
          user.authVersion !== row.authVersion ||
          this.digest('email', user.email.toLowerCase()) !== row.emailHash
        )
          throw new BadRequestException(TOKEN_INVALID);
        await this.credentials.change(manager, user, passwordHash);
        await repo.update(row.emailHash, {
          usedAt: new Date(),
          codeHash: null,
          resetTokenHash: null,
          tokenExpiresAt: null,
        });
        await this.audit.record(
          {
            action: 'auth.password.reset',
            userId: user.id,
            resourceType: 'user',
            resourceId: user.id,
            ip: meta.ip,
            userAgent: meta.userAgent,
            summary: '用户通过邮箱验证重置密码',
            metadata: { sessionRevocation: 'REQUESTED' },
          },
          manager,
        );
        return user.id;
      }),
    );
    await this.credentials.finish(userId);
    return { success: true as const, message: '密码重置成功，请使用新密码登录。' };
  }

  private async reserve(manager: EntityManager, emailHash: string, ipHash: string): Promise<void> {
    const now = new Date();
    const keys = [
      { key: emailHash, limit: 5, email: true },
      { key: ipHash, limit: 10, email: false },
    ].sort((a, b) => a.key.localeCompare(b.key));
    for (const entry of keys) {
      await manager.query(
        'INSERT INTO sys_password_reset_rate (key_hash, window_start, attempts) VALUES (?, ?, 0) ON DUPLICATE KEY UPDATE key_hash = key_hash',
        [entry.key, now],
      );
      const [row] = await manager.query(
        'SELECT * FROM sys_password_reset_rate WHERE key_hash = ? FOR UPDATE',
        [entry.key],
      );
      const fresh = now.getTime() - new Date(row.window_start).getTime() >= 900_000;
      const count = fresh ? 0 : Number(row.attempts);
      if (
        entry.email &&
        row.last_sent_at &&
        now.getTime() - new Date(row.last_sent_at).getTime() < 60_000
      )
        throw new HttpException('验证码已发送，请 60 秒后再试', HttpStatus.TOO_MANY_REQUESTS);
      if (count >= entry.limit)
        throw new HttpException(
          '验证码请求过于频繁，请 15 分钟后再试',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      await manager.query(
        'UPDATE sys_password_reset_rate SET window_start = ?, last_sent_at = ?, attempts = ? WHERE key_hash = ?',
        [fresh ? now : row.window_start, now, count + 1, entry.key],
      );
    }
  }
  private normalize(email: string): string {
    if (typeof email !== 'string' || email.trim().length > 191 || !isEmail(email.trim()))
      throw new BadRequestException('请输入有效的邮箱地址');
    return email.trim().toLowerCase();
  }
  private digest(purpose: string, value: string): string {
    return createHmac('sha256', this.config.getOrThrow<string>('auth.refreshPepper'))
      .update('doccrm-password-reset:' + purpose + ':' + value)
      .digest('hex');
  }
  private async safe<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.warn(
        {
          message: 'Password reset operation failed',
          errorType: error instanceof Error ? error.name : 'UnknownError',
        },
        'PasswordResetService',
      );
      throw new InternalServerErrorException('密码重置未完成，请稍后重试');
    }
  }
}
