import { createHash } from 'node:crypto';
import {
  Global,
  Inject,
  Injectable,
  type LoggerService,
  Module,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import Redis from 'ioredis';
import { withTimeout } from '../common/utils/with-timeout';

export const REDIS_CLIENT = Symbol('REDIS_CLIENT');

export interface DependencyStatusResult {
  status: 'up' | 'down';
  latencyMs: number | null;
  reason?: string;
}

export interface LoginRateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  constructor(
    @Inject(REDIS_CLIENT)
    private readonly client: Redis,
    @Inject(WINSTON_MODULE_NEST_PROVIDER)
    private readonly logger: LoggerService,
    private readonly config: ConfigService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.client.on('error', (error: Error) => {
      this.logger.warn(
        { message: 'Redis client error', errorType: error.name, errorMessage: error.message },
        'RedisService',
      );
    });

    try {
      await this.client.connect();
    } catch (error) {
      this.logger.error(
        {
          message: 'Redis initial connection failed',
          errorType: error instanceof Error ? error.name : 'UnknownError',
        },
        undefined,
        'RedisService',
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
  }

  async ping(): Promise<string> {
    return this.client.ping();
  }

  async getStatus(): Promise<DependencyStatusResult> {
    const startedAt = process.hrtime.bigint();

    try {
      const result = await withTimeout(this.ping(), 2000, 'Redis health check timed out');
      const latencyMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;

      return {
        status: result === 'PONG' ? 'up' : 'down',
        latencyMs: Number(latencyMs.toFixed(2)),
      };
    } catch (error) {
      return {
        status: 'down',
        latencyMs: null,
        reason: error instanceof Error ? error.name : 'UnknownError',
      };
    }
  }

  async isAccessTokenDenied(tokenId: string): Promise<boolean> {
    try {
      return (await this.client.exists(this.accessDeniedKey(tokenId))) === 1;
    } catch (error) {
      this.logger.warn(
        {
          message: 'Access token denylist check failed; request continues',
          errorType: error instanceof Error ? error.name : 'UnknownError',
        },
        'RedisService',
      );
      return false;
    }
  }

  async denyAccessToken(tokenId: string, ttlSeconds: number): Promise<void> {
    if (ttlSeconds <= 0) {
      return;
    }

    await this.client.set(this.accessDeniedKey(tokenId), '1', 'EX', ttlSeconds);
  }

  async getLoginRateLimit(ip: string, email: string): Promise<LoginRateLimitResult> {
    const key = this.loginFailureKey(ip, email);
    const count = Number((await this.client.get(key)) ?? 0);
    const maxAttempts = this.config.get<number>('auth.loginMaxAttempts', 5);
    const ttl = await this.client.ttl(key);

    return {
      allowed: count < maxAttempts,
      remaining: Math.max(maxAttempts - count, 0),
      retryAfterSeconds: ttl > 0 ? ttl : 0,
    };
  }

  async recordLoginFailure(ip: string, email: string): Promise<void> {
    const key = this.loginFailureKey(ip, email);
    const windowSeconds = this.config.get<number>('auth.loginWindowSeconds', 900);

    await this.client.multi().incr(key).expire(key, windowSeconds).exec();
  }

  async clearLoginFailures(ip: string, email: string): Promise<void> {
    await this.client.del(this.loginFailureKey(ip, email));
  }

  async issueEmailVerificationCode(
    emailHash: string,
    ipHash: string,
    codeHash: string,
    ttlSeconds = 600,
    cooldownSeconds = 60,
    ipWindowSeconds = 900,
    maxIpRequests = 10,
  ): Promise<'issued' | 'cooldown' | 'rate_limited'> {
    const result = Number(
      await this.client.eval(
        `
          if redis.call('EXISTS', KEYS[1]) == 1 then
            return -1
          end

          local requestCount = redis.call('INCR', KEYS[2])
          if requestCount == 1 then
            redis.call('EXPIRE', KEYS[2], ARGV[1])
          end
          if requestCount > tonumber(ARGV[2]) then
            return -2
          end

          redis.call('DEL', KEYS[4])
          redis.call('SET', KEYS[3], ARGV[3], 'EX', ARGV[4])
          redis.call('SET', KEYS[1], '1', 'EX', ARGV[5])
          return 1
        `,
        4,
        this.emailVerificationKey(emailHash, 'cooldown'),
        this.emailVerificationIpKey(ipHash),
        this.emailVerificationKey(emailHash, 'code'),
        this.emailVerificationKey(emailHash, 'attempts'),
        ipWindowSeconds,
        maxIpRequests,
        codeHash,
        ttlSeconds,
        cooldownSeconds,
      ),
    );

    if (result === -1) return 'cooldown';
    if (result === -2) return 'rate_limited';
    return 'issued';
  }

  async consumeEmailVerificationCode(
    emailHash: string,
    codeHash: string,
    ttlSeconds = 600,
    maxAttempts = 5,
  ): Promise<'verified' | 'invalid' | 'expired' | 'locked'> {
    const result = Number(
      await this.client.eval(
        `
          local storedHash = redis.call('GET', KEYS[1])
          if not storedHash then
            return -1
          end

          local attempts = redis.call('INCR', KEYS[2])
          if attempts == 1 then
            redis.call('EXPIRE', KEYS[2], ARGV[2])
          end

          if storedHash == ARGV[1] then
            redis.call('DEL', KEYS[1], KEYS[2], KEYS[3])
            return 1
          end

          if attempts >= tonumber(ARGV[3]) then
            redis.call('DEL', KEYS[1], KEYS[2], KEYS[3])
            return -2
          end

          return 0
        `,
        3,
        this.emailVerificationKey(emailHash, 'code'),
        this.emailVerificationKey(emailHash, 'attempts'),
        this.emailVerificationKey(emailHash, 'cooldown'),
        codeHash,
        ttlSeconds,
        maxAttempts,
      ),
    );

    if (result === 1) return 'verified';
    if (result === -1) return 'expired';
    if (result === -2) return 'locked';
    return 'invalid';
  }

  async checkEmailVerificationCode(
    emailHash: string,
    codeHash: string,
    ttlSeconds = 600,
    maxAttempts = 5,
  ): Promise<'verified' | 'invalid' | 'expired' | 'locked'> {
    const result = Number(
      await this.client.eval(
        `
          local storedHash = redis.call('GET', KEYS[1])
          if not storedHash then
            return -1
          end

          if storedHash == ARGV[1] then
            return 1
          end

          local attempts = redis.call('INCR', KEYS[2])
          if attempts == 1 then
            redis.call('EXPIRE', KEYS[2], ARGV[2])
          end

          if attempts >= tonumber(ARGV[3]) then
            redis.call('DEL', KEYS[1], KEYS[2], KEYS[3])
            return -2
          end

          return 0
        `,
        3,
        this.emailVerificationKey(emailHash, 'code'),
        this.emailVerificationKey(emailHash, 'attempts'),
        this.emailVerificationKey(emailHash, 'cooldown'),
        codeHash,
        ttlSeconds,
        maxAttempts,
      ),
    );

    if (result === 1) return 'verified';
    if (result === -1) return 'expired';
    if (result === -2) return 'locked';
    return 'invalid';
  }

  async clearEmailVerificationCode(emailHash: string): Promise<void> {
    await this.client.del(
      this.emailVerificationKey(emailHash, 'code'),
      this.emailVerificationKey(emailHash, 'cooldown'),
      this.emailVerificationKey(emailHash, 'attempts'),
    );
  }

  async flushCurrentDatabase(): Promise<void> {
    await this.client.flushdb();
  }

  private emailVerificationKey(
    emailHash: string,
    suffix: 'code' | 'cooldown' | 'attempts',
  ): string {
    return `auth:email-verification:${suffix}:${emailHash}`;
  }

  private emailVerificationIpKey(ipHash: string): string {
    return `auth:email-verification:ip:${ipHash}`;
  }

  private accessDeniedKey(tokenId: string): string {
    return `auth:denied:${tokenId}`;
  }

  private loginFailureKey(ip: string, email: string): string {
    const emailHash = createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
    return `auth:login:fail:${ip}:${emailHash}`;
  }
}

@Global()
@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService): Redis =>
        new Redis({
          host: config.getOrThrow<string>('redis.host'),
          port: config.getOrThrow<number>('redis.port'),
          password: config.getOrThrow<string>('redis.password'),
          db: config.get<number>('redis.db', 0),
          keyPrefix: config.get<string>('redis.keyPrefix', 'doccrm:'),
          lazyConnect: true,
          maxRetriesPerRequest: 3,
          retryStrategy: (times: number) => Math.min(times * 200, 2000),
          connectionName: 'doccrm-api',
        }),
    },
    RedisService,
  ],
  exports: [RedisService, REDIS_CLIENT],
})
export class RedisModule {}
