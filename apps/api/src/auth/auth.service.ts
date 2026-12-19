import { RegistrationInvitationsService } from '../rbac/registration-invitations.service';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  type LoggerService,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  AuthTokenData,
  AuthUser,
  LogoutResponseData,
  RegisterResponseData,
  RegistrationAccountState,
  RegistrationPrecheckResponse,
  SendEmailVerificationResponse,
} from '@doccrm/shared';
import { DataSource, type EntityManager, IsNull } from 'typeorm';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import { AuditService } from '../logging/audit.service';
import { RefreshTokenEntity } from '../database/entities/refresh-token.entity';
import { RegistrationDeviceUseEntity } from '../database/entities/registration-device-use.entity';
import { UserRoleEntity } from '../database/entities/user-role.entity';
import { UserEntity } from '../database/entities/user.entity';
import { RedisService } from '../redis/redis.module';
import { PasswordService } from '../users/password.service';
import { UsersService } from '../users/users.service';
import { EmailVerificationService } from './email-verification.service';
import type { LoginDto } from './dto/login.dto';
import type { RegisterDto, RegistrationPrecheckDto } from './dto/register.dto';
import { TokenService } from './token.service';

export const REGISTRATION_MESSAGES = {
  PENDING: '您的注册申请正在审核中，请耐心等待管理员审核。',
  APPROVED: '该邮箱已注册，请直接登录。',
  REJECTED: '该账号此前审核未通过，您可以重新提交注册申请。',
  UNAVAILABLE: '该邮箱暂不可用于注册，请联系管理员。',
  DEVICE: '该浏览器设备已完成注册，不能重复注册',
  STATE_CHANGED: '注册申请状态已更新，请重新获取验证码后再试',
} as const;

export interface RequestMeta {
  ip: string;
  userAgent: string | null;
}

export interface AuthSession {
  data: AuthTokenData;
  refreshToken: string;
}

interface RefreshOutcome {
  session?: AuthSession;
  reuseDetected?: boolean;
  invalid?: boolean;
  disabled?: boolean;
  userId?: string;
}

@Injectable()
export class AuthService {
  private readonly registrationAttempts = new Map<string, { count: number; startedAt: number }>();
  private readonly precheckAttempts = new Map<string, { count: number; startedAt: number }>();

  constructor(
    private readonly usersService: UsersService,
    private readonly passwordService: PasswordService,
    private readonly tokenService: TokenService,
    private readonly redisService: RedisService,
    private readonly emailVerificationService: EmailVerificationService,
    private readonly auditService: AuditService,
    private readonly configService: ConfigService,
    private readonly dataSource: DataSource,
    @Inject(WINSTON_MODULE_NEST_PROVIDER)
    private readonly logger: LoggerService,
    private readonly invitations: RegistrationInvitationsService,
  ) {}

  async sendEmailVerificationCode(
    email: string,
    ip: string,
  ): Promise<SendEmailVerificationResponse> {
    const normalizedEmail = this.usersService.normalizeEmail(email);
    // Do not disclose whether an address is already registered from this public endpoint.
    return this.emailVerificationService.sendCode(normalizedEmail, ip);
  }

  async precheckRegistration(
    dto: RegistrationPrecheckDto,
    ip: string,
  ): Promise<RegistrationPrecheckResponse> {
    this.checkPrecheckRate(ip || 'unknown');

    await this.validateRegistrationInvitation(dto.invitationCode);

    const email = this.usersService.normalizeEmail(dto.email);
    await this.emailVerificationService.checkCode(email, dto.verificationCode);

    const user = await this.dataSource
      .getRepository(UserEntity)
      .findOne({ where: { email }, withDeleted: true });

    return this.toRegistrationState(user);
  }

  async register(dto: RegisterDto, meta: RequestMeta): Promise<RegisterResponseData> {
    const ip = meta.ip || 'unknown';
    this.checkRegistrationRate(ip);

    const isTeamInvite = await this.validateRegistrationInvitation(dto.invitationCode);

    const email = this.usersService.normalizeEmail(dto.email);
    await this.emailVerificationService.verifyCode(email, dto.verificationCode);

    const fingerprintHash = createHmac(
      'sha256',
      this.configService.getOrThrow<string>('auth.refreshPepper'),
    )
      .update(`doccrm-registration-device:${dto.fingerprint.toLowerCase()}`)
      .digest('hex');
    const passwordHash = await this.passwordService.hash(dto.password);
    const now = new Date();

    let resubmitted = false;

    try {
      resubmitted = await this.dataSource.transaction(async (manager) => {
        if (isTeamInvite) await this.invitations.lockForRegistration(manager, dto.invitationCode);
        const userRepository = manager.getRepository(UserEntity);
        const existingUser = await userRepository.findOne({
          where: { email },
          withDeleted: true,
          lock: { mode: 'pessimistic_write' },
        });

        if (existingUser) {
          const state = this.resolveRegistrationState(existingUser);
          if (state !== 'REJECTED') {
            throw this.registrationStateError(state);
          }

          await this.claimRegistrationDevice(manager, existingUser.id, fingerprintHash);

          await manager.getRepository(UserRoleEntity).delete({ userId: existingUser.id });
          await manager
            .getRepository(RefreshTokenEntity)
            .update(
              { userId: existingUser.id, revokedAt: IsNull() },
              { revokedAt: now },
            );

          existingUser.passwordHash = passwordHash;
          existingUser.status = 'PENDING';
          existingUser.authVersion += 1;
          existingUser.primaryDepartmentId = null;
          existingUser.lastLoginAt = null;
          existingUser.registrationSubmittedAt = now;
          existingUser.registrationAttempt = (existingUser.registrationAttempt ?? 0) + 1;
          await userRepository.save(existingUser);

          if (isTeamInvite) {
            await this.invitations.consume(manager, dto.invitationCode, existingUser.id);
          }

          await this.auditService.record(
            {
              action: 'auth.register.resubmitted',
              userId: existingUser.id,
              resourceType: 'user',
              resourceId: existingUser.id,
              ip: meta.ip,
              userAgent: meta.userAgent,
              summary: `重新提交企业账号注册申请：${email}`,
              metadata: {
                email,
                status: 'PENDING',
                resubmitted: true,
                previousStatus: 'REJECTED',
                attempt: existingUser.registrationAttempt,
                fingerprintRecorded: true,
              },
            },
            manager,
          );

          return true;
        }

        await this.assertRegistrationDeviceAvailable(manager, fingerprintHash);

        const user = userRepository.create({
          username: `reg_${randomUUID().replace(/-/g, '').slice(0, 20)}`,
          email,
          passwordHash,
          displayName: email.slice(0, email.lastIndexOf('@')).slice(0, 100) || 'DocCRM用户',
          phone: null,
          primaryDepartmentId: null,
          status: 'PENDING',
          authVersion: 0,
          lastLoginAt: null,
          registrationSubmittedAt: now,
          registrationAttempt: 1,
        });
        const savedUser = await userRepository.save(user);

        await manager.getRepository(RegistrationDeviceUseEntity).insert({
          fingerprintHash,
          userId: savedUser.id,
        });

        if (isTeamInvite) {
          await this.invitations.consume(manager, dto.invitationCode, savedUser.id);
        }

        await this.auditService.record(
          {
            action: 'auth.register.succeeded',
            userId: savedUser.id,
            resourceType: 'user',
            resourceId: savedUser.id,
            ip: meta.ip,
            userAgent: meta.userAgent,
            summary: `提交企业账号注册申请：${email}`,
            metadata: {
              email,
              status: 'PENDING',
              resubmitted: false,
              attempt: 1,
              fingerprintRecorded: true,
            },
          },
          manager,
        );

        return false;
      });
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }

      const driverError = (error as { driverError?: { code?: string; errno?: number } })
        .driverError;
      if (driverError?.code === 'ER_DUP_ENTRY' || driverError?.errno === 1062) {
        const existingUser = await this.dataSource
          .getRepository(UserEntity)
          .findOne({ where: { email }, withDeleted: true });

        if (existingUser) {
          const state = this.resolveRegistrationState(existingUser);
          throw this.registrationStateError(state);
        }

        throw new ConflictException(REGISTRATION_MESSAGES.DEVICE);
      }

      throw error;
    }

    return {
      registered: true,
      pendingApproval: true,
      ...(resubmitted ? { resubmitted: true } : {}),
    };
  }

  private async validateRegistrationInvitation(invitationCode: string): Promise<boolean> {
    const isTeamInvite = invitationCode.startsWith('inv_');
    if (isTeamInvite) {
      await this.invitations.validate(invitationCode);
      return true;
    }

    const expectedCode = this.configService.get<string>(
      'auth.registrationInviteCode',
      'jitword168',
    );
    const submittedCode = Buffer.from(invitationCode.trim(), 'utf8');
    const expectedCodeBuffer = Buffer.from(expectedCode, 'utf8');

    if (
      submittedCode.length !== expectedCodeBuffer.length ||
      !timingSafeEqual(submittedCode, expectedCodeBuffer)
    ) {
      throw new BadRequestException('邀请码不正确，请检查后重试');
    }

    return false;
  }

  private resolveRegistrationState(user: UserEntity | null): RegistrationAccountState {
    if (!user || user.deletedAt) return 'UNAVAILABLE';
    if (user.status === 'PENDING') return 'PENDING';
    if (user.status === 'ACTIVE') return 'APPROVED';
    if (user.status === 'REJECTED') return 'REJECTED';
    return 'UNAVAILABLE';
  }

  private toRegistrationState(user: UserEntity | null): RegistrationPrecheckResponse {
    if (!user) {
      return { state: 'NEW', canSubmit: true, message: '' };
    }

    const state = this.resolveRegistrationState(user);
    if (state === 'PENDING') {
      return { state, canSubmit: false, message: REGISTRATION_MESSAGES.PENDING };
    }
    if (state === 'APPROVED') {
      return { state, canSubmit: false, message: REGISTRATION_MESSAGES.APPROVED };
    }
    if (state === 'REJECTED') {
      return { state, canSubmit: true, message: REGISTRATION_MESSAGES.REJECTED };
    }
    return { state: 'UNAVAILABLE', canSubmit: false, message: REGISTRATION_MESSAGES.UNAVAILABLE };
  }

  private registrationStateError(state: RegistrationAccountState): ConflictException {
    if (state === 'PENDING') return new ConflictException(REGISTRATION_MESSAGES.PENDING);
    if (state === 'APPROVED') return new ConflictException(REGISTRATION_MESSAGES.APPROVED);
    if (state === 'REJECTED') return new ConflictException(REGISTRATION_MESSAGES.STATE_CHANGED);
    return new ConflictException(REGISTRATION_MESSAGES.UNAVAILABLE);
  }

  private async assertRegistrationDeviceAvailable(
    manager: EntityManager,
    fingerprintHash: string,
  ): Promise<void> {
    const existing = await manager
      .getRepository(RegistrationDeviceUseEntity)
      .findOne({ where: { fingerprintHash } });
    if (existing) {
      throw new ConflictException(REGISTRATION_MESSAGES.DEVICE);
    }
  }

  private async claimRegistrationDevice(
    manager: EntityManager,
    userId: string,
    fingerprintHash: string,
  ): Promise<void> {
    const repository = manager.getRepository(RegistrationDeviceUseEntity);
    const fingerprintOwner = await repository.findOne({ where: { fingerprintHash } });
    if (fingerprintOwner && fingerprintOwner.userId !== userId) {
      throw new ConflictException(REGISTRATION_MESSAGES.DEVICE);
    }

    const ownDevice = await repository.findOne({ where: { userId } });
    if (!ownDevice) {
      await repository.insert({ fingerprintHash, userId });
      return;
    }

    if (ownDevice.fingerprintHash !== fingerprintHash) {
      await repository.update({ id: ownDevice.id }, { fingerprintHash });
    }
  }

  private checkRegistrationRate(ip: string): void {
    this.checkRateLimit(this.registrationAttempts, ip, 10, '注册尝试过于频繁，请 15 分钟后再试');
  }

  private checkPrecheckRate(ip: string): void {
    this.checkRateLimit(
      this.precheckAttempts,
      ip,
      30,
      '注册状态检查过于频繁，请稍后再试',
    );
  }

  private checkRateLimit(
    attempts: Map<string, { count: number; startedAt: number }>,
    ip: string,
    maxAttempts: number,
    message: string,
  ): void {
    const now = Date.now();
    const windowMs = 15 * 60 * 1000;
    const entry = attempts.get(ip);

    if (!entry || now - entry.startedAt >= windowMs) {
      attempts.set(ip, { count: 1, startedAt: now });
    } else if (entry.count >= maxAttempts) {
      throw new HttpException(message, HttpStatus.TOO_MANY_REQUESTS);
    } else {
      entry.count += 1;
    }

    if (attempts.size > 2000) {
      for (const [key, value] of attempts) {
        if (now - value.startedAt >= windowMs) {
          attempts.delete(key);
        }
      }
    }
  }

  async login(dto: LoginDto, meta: RequestMeta): Promise<AuthSession> {
    const email = this.usersService.normalizeEmail(dto.email);

    try {
      const rateLimit = await this.redisService.getLoginRateLimit(meta.ip, email);

      if (!rateLimit.allowed) {
        void this.auditService.record({
          action: 'auth.login.blocked',
          ip: meta.ip,
          userAgent: meta.userAgent,
          metadata: {
            email,
            retryAfterSeconds: rateLimit.retryAfterSeconds,
          },
        });

        throw new HttpException(
          {
            message: '登录尝试过于频繁，请稍后再试',
            retryAfterSeconds: rateLimit.retryAfterSeconds,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }

      this.logger.warn(
        {
          message: 'Login rate limit unavailable; continuing with password verification',
          errorType: error instanceof Error ? error.name : 'UnknownError',
        },
        'AuthService',
      );
    }

    const user = await this.usersService.findByEmailWithPassword(email);
    const passwordValid = user
      ? await this.passwordService.verify(user.passwordHash, dto.password)
      : await this.passwordService.verifyDummy(dto.password);

    if (!user || !passwordValid) {
      await this.safeRecordLoginFailure(meta.ip, email);

      void this.auditService.record({
        action: 'auth.login.failed',
        userId: user?.id ?? null,
        ip: meta.ip,
        userAgent: meta.userAgent,
        metadata: {
          email,
          reason: !user ? 'unknown_user' : 'invalid_password',
        },
      });

      throw new UnauthorizedException('邮箱或密码错误');
    }

    if (user.status === 'PENDING') {
      void this.auditService.record({
        action: 'auth.login.pending',
        userId: user.id,
        ip: meta.ip,
        userAgent: meta.userAgent,
        metadata: { email },
      });
      throw new ForbiddenException('注册申请正在等待管理员审核，通过后即可登录');
    }

    if (user.status !== 'ACTIVE') {
      await this.safeRecordLoginFailure(meta.ip, email);
      void this.auditService.record({
        action: 'auth.login.failed',
        userId: user.id,
        ip: meta.ip,
        userAgent: meta.userAgent,
        metadata: { email, reason: 'disabled_user' },
      });
      throw new UnauthorizedException('邮箱或密码错误');
    }

    const loginAt = new Date();
    await this.usersService.updateLastLogin(user.id, loginAt);
    user.lastLoginAt = loginAt;

    const session = await this.createSession(user, meta);

    await this.safeClearLoginFailures(meta.ip, email);

    void this.auditService.record({
      action: 'auth.login.succeeded',
      userId: user.id,
      ip: meta.ip,
      userAgent: meta.userAgent,
      metadata: { email },
    });

    return session;
  }

  async refresh(rawRefreshToken: string | undefined, meta: RequestMeta): Promise<AuthSession> {
    if (!rawRefreshToken) {
      throw new UnauthorizedException('登录状态已失效，请重新登录');
    }

    const tokenHash = this.tokenService.hashRefreshToken(rawRefreshToken);
    const now = new Date();
    const outcome: RefreshOutcome = {};

    await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(RefreshTokenEntity);
      const stored = await repository.findOne({
        where: { tokenHash },
        lock: { mode: 'pessimistic_write' },
      });

      if (!stored) {
        throw new UnauthorizedException('登录状态已失效，请重新登录');
      }

      outcome.userId = stored.userId;

      if (stored.revokedAt) {
        await repository.update({ familyId: stored.familyId }, { revokedAt: now });
        outcome.reuseDetected = true;
        return;
      }

      if (stored.expiresAt.getTime() <= now.getTime()) {
        stored.revokedAt = now;
        await repository.save(stored);
        outcome.invalid = true;
        return;
      }

      const user = await manager.findOne(UserEntity, { where: { id: stored.userId } });

      if (!user || user.status !== 'ACTIVE') {
        await repository.update({ familyId: stored.familyId }, { revokedAt: now });
        outcome.disabled = true;
        return;
      }

      const nextRawToken = this.tokenService.generateRefreshToken();
      const refreshTtlSeconds = this.configService.get<number>('auth.refreshTtlSeconds', 604800);
      const nextToken = repository.create({
        userId: user.id,
        familyId: stored.familyId,
        tokenHash: this.tokenService.hashRefreshToken(nextRawToken),
        expiresAt: new Date(now.getTime() + refreshTtlSeconds * 1000),
        revokedAt: null,
        replacedByTokenId: null,
        createdByIp: meta.ip,
        userAgent: meta.userAgent,
      });
      const savedNextToken = await repository.save(nextToken);

      stored.revokedAt = now;
      stored.replacedByTokenId = savedNextToken.id;
      await repository.save(stored);

      const authUser = this.usersService.toAuthUser(user);
      const accessToken = await this.tokenService.issueAccessToken(authUser, user.authVersion);

      outcome.session = {
        data: {
          accessToken: accessToken.token,
          tokenType: 'Bearer',
          expiresIn: accessToken.expiresIn,
          user: authUser,
        },
        refreshToken: nextRawToken,
      };
    });

    if (outcome.reuseDetected) {
      void this.auditService.record({
        action: 'auth.refresh.reuse_detected',
        userId: outcome.userId ?? null,
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException('刷新凭证已失效，请重新登录');
    }

    if (outcome.invalid) {
      throw new UnauthorizedException('登录状态已失效，请重新登录');
    }

    if (outcome.disabled) {
      throw new UnauthorizedException('账号不可用，请联系管理员');
    }

    if (!outcome.session) {
      throw new UnauthorizedException('登录状态已失效，请重新登录');
    }

    void this.auditService.record({
      action: 'auth.refresh.succeeded',
      userId: outcome.userId ?? null,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    return outcome.session;
  }

  async logout(
    user: AuthUser,
    accessTokenId: string | undefined,
    accessTokenExpiresAt: number | undefined,
    meta: RequestMeta,
  ): Promise<LogoutResponseData> {
    const now = new Date();
    const repository = this.dataSource.getRepository(RefreshTokenEntity);
    const result = await repository
      .createQueryBuilder()
      .update(RefreshTokenEntity)
      .set({ revokedAt: now })
      .where('user_id = :userId AND revoked_at IS NULL', { userId: user.id })
      .execute();

    if (accessTokenId && accessTokenExpiresAt) {
      const ttlSeconds = accessTokenExpiresAt - Math.floor(Date.now() / 1000);

      try {
        await this.redisService.denyAccessToken(accessTokenId, ttlSeconds);
      } catch (error) {
        this.logger.warn(
          {
            message: 'Failed to denylist access token; it will expire naturally',
            errorType: error instanceof Error ? error.name : 'UnknownError',
          },
          'AuthService',
        );
      }
    }

    void this.auditService.record({
      action: 'auth.logout',
      userId: user.id,
      ip: meta.ip,
      userAgent: meta.userAgent,
      metadata: { revokedSessions: result.affected ?? 0 },
    });

    return { revokedSessions: result.affected ?? 0 };
  }

  private async createSession(user: UserEntity, meta: RequestMeta): Promise<AuthSession> {
    return this.dataSource.transaction(async (manager) => {
      // Serialize issuance with password resets so an old-password login cannot
      // insert a live refresh token after the reset has revoked existing tokens.
      const current = await manager.getRepository(UserEntity).findOne({
        where: { id: user.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!current || current.status !== 'ACTIVE' || current.authVersion !== user.authVersion) {
        throw new UnauthorizedException('登录状态已失效，请重新登录');
      }
      const authUser = this.usersService.toAuthUser(user);
      const accessToken = await this.tokenService.issueAccessToken(authUser, user.authVersion);
      const refreshToken = this.tokenService.generateRefreshToken();
      const refreshTtlSeconds = this.configService.get<number>('auth.refreshTtlSeconds', 604800);

      const repository = manager.getRepository(RefreshTokenEntity);
      await repository.insert({
        userId: user.id,
        familyId: randomUUID(),
        tokenHash: this.tokenService.hashRefreshToken(refreshToken),
        expiresAt: new Date(Date.now() + refreshTtlSeconds * 1000),
        revokedAt: null,
        replacedByTokenId: null,
        createdByIp: meta.ip,
        userAgent: meta.userAgent,
      });

      return {
        data: {
          accessToken: accessToken.token,
          tokenType: 'Bearer',
          expiresIn: accessToken.expiresIn,
          user: authUser,
        },
        refreshToken,
      };
    });
  }

  private async safeRecordLoginFailure(ip: string, email: string): Promise<void> {
    try {
      await this.redisService.recordLoginFailure(ip, email);
    } catch (error) {
      this.logger.warn(
        {
          message: 'Failed to record login failure in Redis',
          errorType: error instanceof Error ? error.name : 'UnknownError',
        },
        'AuthService',
      );
    }
  }

  private async safeClearLoginFailures(ip: string, email: string): Promise<void> {
    try {
      await this.redisService.clearLoginFailures(ip, email);
    } catch (error) {
      this.logger.warn(
        {
          message: 'Failed to clear login failure counter in Redis',
          errorType: error instanceof Error ? error.name : 'UnknownError',
        },
        'AuthService',
      );
    }
  }
}
