import { personalCloudModelUrl, privateModelUrl } from './private-model';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { DataSource, IsNull, type EntityManager } from 'typeorm';
import { OperationLogEntity } from '../database/entities/operation-log.entity';
import { AiProviderEntity, AiCallLogEntity } from './ai-provider.entity';
import { AiKeyVaultService } from './ai-key-vault.service';
import type {
  SaveAiProviderDto,
  AiLogQueryDto,
  SavePersonalAiProviderDto,
} from './ai-provider.dto';
import { AiTransportError, consumeCompletion, type AiMessage, type AiUsage } from './ai-transport';

const PERSONAL_AI_CONSENT_VERSION = '2026-11-17-v1';
const PERSONAL_AI_PROVIDER_DEFINITIONS = [
  {
    code: 'deepseek',
    label: 'DeepSeek',
    description: '深度求索',
    apiBase: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner'],
  },
  {
    code: 'kimi',
    label: 'Kimi',
    description: '月之暗面',
    apiBase: 'https://api.moonshot.cn/v1',
    defaultModel: 'kimi-k2.5',
    models: ['kimi-k2.5', 'kimi-k2-thinking'],
  },
  {
    code: 'qwen',
    label: '通义千问',
    description: '阿里云百炼',
    apiBase: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    models: ['qwen-plus', 'qwen-max', 'qwen-turbo'],
  },
] as const;
@Injectable()
export class AiProviderService {
  constructor(
    private readonly db: DataSource,
    private readonly config: ConfigService,
    private readonly vault: AiKeyVaultService,
  ) {}
  private personalDefinition(code: string) {
    const definition = PERSONAL_AI_PROVIDER_DEFINITIONS.find((item) => item.code === code);
    if (!definition) throw new BadRequestException('暂不支持该 AI 服务商');
    return definition;
  }
  private normalizePersonalModel(raw: unknown, fallback: string) {
    const model = typeof raw === 'string' ? raw.trim() : '';
    const value = model || fallback;
    if (!value || value.length > 191 || /[\r\n]/.test(value))
      throw new BadRequestException('模型名称不正确');
    return value;
  }
  async personalSettings(userId: string) {
    await this.requireSchema();
    const rows = await this.db.getRepository(AiProviderEntity).find({
      where: { ownerUserId: userId },
      order: { updatedAt: 'DESC' },
    });
    const byCode = new Map(rows.map((row) => [row.providerCode, row]));
    const active = rows.find((row) => row.enabled && row.isDefault) ?? null;
    const activeDefinition = PERSONAL_AI_PROVIDER_DEFINITIONS.find(
      (item) => item.code === active?.providerCode,
    );
    return {
      enabled: !!active,
      activeProvider: active?.providerCode ?? null,
      activeProviderLabel: activeDefinition?.label ?? null,
      providers: PERSONAL_AI_PROVIDER_DEFINITIONS.map((definition) => {
        const row = byCode.get(definition.code);
        return {
          provider: definition.code,
          label: definition.label,
          description: definition.description,
          apiBase: definition.apiBase,
          models: [...definition.models],
          configured: !!row?.hasKey,
          enabled: !!row?.enabled && !!row?.isDefault,
          consentConfirmed: row?.consentVersion === PERSONAL_AI_CONSENT_VERSION && !!row.consentAt,
          model: row?.model ?? definition.defaultModel,
          temperature: row?.temperature ?? 0.7,
          updatedAt: row?.updatedAt?.toISOString() ?? null,
        };
      }),
    };
  }
  async savePersonal(userId: string, providerCode: string, dto: SavePersonalAiProviderDto) {
    await this.requireSchema();
    if (dto.consentAccepted !== true)
      throw new BadRequestException('请先确认第三方 AI 数据传输提示');
    const definition = this.personalDefinition(providerCode);
    const model = this.normalizePersonalModel(dto.model, definition.defaultModel);
    const temperature = dto.temperature ?? 0.7;
    if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2)
      throw new BadRequestException('Temperature 必须在 0 到 2 之间');
    const repo = this.db.getRepository(AiProviderEntity);
    const existing = await repo
      .createQueryBuilder('p')
      .addSelect('p.encryptedKey')
      .withDeleted()
      .where('p.owner_user_id=:userId AND p.provider_code=:providerCode', { userId, providerCode })
      .getOne();
    const providerId = existing?.id ?? randomUUID();
    const suppliedKey = typeof dto.apiKey === 'string' ? dto.apiKey.trim() : '';
    if (suppliedKey.length > 4096 || /[\r\n]/.test(suppliedKey))
      throw new BadRequestException('API Key 格式不正确或长度超过限制');
    const encryptedKey = suppliedKey
      ? await this.vault.encrypt(providerId, suppliedKey)
      : (existing?.encryptedKey ?? null);
    if (!encryptedKey) throw new BadRequestException('首次配置请填写 API Key');
    await this.db.transaction(async (manager) => {
      const personalRepo = manager.getRepository(AiProviderEntity);
      const row =
        (await personalRepo
          .createQueryBuilder('p')
          .addSelect('p.encryptedKey')
          .withDeleted()
          .setLock('pessimistic_write')
          .where('p.owner_user_id=:userId AND p.provider_code=:providerCode', {
            userId,
            providerCode,
          })
          .getOne()) ??
        personalRepo.create({
          id: providerId,
          ownerUserId: userId,
          providerCode,
          isDefault: false,
          enabled: false,
          hasKey: false,
          version: 0,
        });
      await personalRepo
        .createQueryBuilder()
        .update()
        .set({ enabled: false, isDefault: false })
        .where('owner_user_id=:userId AND deleted_at IS NULL', { userId })
        .execute();
      row.ownerUserId = userId;
      row.providerCode = definition.code;
      row.name = definition.label;
      row.baseUrl = definition.apiBase;
      row.model = model;
      row.encryptedKey = encryptedKey;
      row.hasKey = true;
      row.temperature = temperature;
      row.maxTokens = 2048;
      row.tokenParameter = 'max_tokens';
      row.includeUsage = true;
      row.timeoutMs = 60000;
      row.retries = 1;
      row.enabled = true;
      row.isDefault = true;
      row.consentVersion = PERSONAL_AI_CONSENT_VERSION;
      row.consentAt = new Date();
      row.deletedAt = null;
      row.version = (row.version || 0) + 1;
      await personalRepo.save(row);
      await this.audit(manager, userId, row.id, 'personal_saved');
    });
    return this.personalSettings(userId);
  }
  async testPersonalConnection(
    userId: string,
    providerCode: string,
    dto: SavePersonalAiProviderDto,
  ) {
    await this.requireSchema();
    if (dto.consentAccepted !== true)
      throw new BadRequestException('测试连接前请先确认第三方 AI 数据传输提示');
    const definition = this.personalDefinition(providerCode);
    const repo = this.db.getRepository(AiProviderEntity);
    const existing = await repo
      .createQueryBuilder('p')
      .addSelect('p.encryptedKey')
      .where('p.owner_user_id=:userId AND p.provider_code=:providerCode', { userId, providerCode })
      .getOne();
    const suppliedKey = typeof dto.apiKey === 'string' ? dto.apiKey.trim() : '';
    const apiKey =
      suppliedKey ||
      (existing?.encryptedKey ? await this.vault.decrypt(existing.id, existing.encryptedKey) : '');
    if (!apiKey) throw new BadRequestException('请填写 API Key 后测试连接');
    if (apiKey.length > 4096 || /[\r\n]/.test(apiKey))
      throw new BadRequestException('API Key 格式不正确或长度超过限制');
    const model = this.normalizePersonalModel(
      dto.model,
      existing?.model ?? definition.defaultModel,
    );
    const temperature = dto.temperature ?? existing?.temperature ?? 0.7;
    const url = personalCloudModelUrl(definition.code, definition.apiBase) + '/chat/completions';
    try {
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: '请只回复 OK。' }],
          ...(providerCode === 'deepseek' && /reasoner/i.test(model) ? {} : { temperature }),
          max_tokens: 8,
          stream: false,
        }),
      });
      await consumeCompletion(response);
      return { success: true, model, message: '连接成功，模型服务可以正常响应。' };
    } catch (error) {
      if (error instanceof AiTransportError) {
        if (error.code === 'PROVIDER_AUTH')
          throw new BadRequestException('连接失败：API Key 无效或没有调用权限');
        if (error.code === 'PROVIDER_RATE_LIMIT')
          throw new ServiceUnavailableException('连接失败：请求频率受限或账户额度不足');
        if (error.code === 'PROVIDER_HTTP_ERROR')
          throw new BadRequestException('连接失败：模型名称或服务商接口配置不正确');
        throw new ServiceUnavailableException('连接失败：模型没有返回有效内容');
      }
      throw new ServiceUnavailableException('连接失败：无法访问 AI 服务商，请检查网络后重试');
    }
  }
  async activatePersonal(userId: string, providerCode: string) {
    await this.requireSchema();
    const definition = this.personalDefinition(providerCode);
    const repo = this.db.getRepository(AiProviderEntity);
    const existing = await repo.findOneBy({ ownerUserId: userId, providerCode: definition.code });
    if (!existing?.hasKey)
      throw new NotFoundException('该服务商尚未保存配置，请先填写 API Key 并保存');
    if (existing.consentVersion !== PERSONAL_AI_CONSENT_VERSION || !existing.consentAt)
      throw new ConflictException('第三方数据传输确认已过期，请重新保存并确认');
    await this.db.transaction(async (manager) => {
      const personalRepo = manager.getRepository(AiProviderEntity);
      await personalRepo
        .createQueryBuilder()
        .update()
        .set({ enabled: false, isDefault: false })
        .where('owner_user_id=:userId AND deleted_at IS NULL', { userId })
        .execute();
      const row = await personalRepo.findOne({
        where: { id: existing.id, ownerUserId: userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!row) throw new NotFoundException('个人模型配置不存在');
      row.enabled = true;
      row.isDefault = true;
      row.version++;
      await personalRepo.save(row);
      await this.audit(manager, userId, row.id, 'personal_activated');
    });
    return this.personalSettings(userId);
  }
  async disablePersonal(userId: string) {
    await this.requireSchema();
    await this.db.transaction(async (manager) => {
      await manager
        .getRepository(AiProviderEntity)
        .createQueryBuilder()
        .update()
        .set({ enabled: false, isDefault: false })
        .where('owner_user_id=:userId AND deleted_at IS NULL', { userId })
        .execute();
      await this.audit(manager, userId, userId, 'personal_disabled');
    });
    return this.personalSettings(userId);
  }
  async removePersonal(userId: string, providerCode: string) {
    await this.requireSchema();
    const definition = this.personalDefinition(providerCode);
    await this.db.transaction(async (manager) => {
      const repo = manager.getRepository(AiProviderEntity);
      const row = await repo.findOne({
        where: { ownerUserId: userId, providerCode: definition.code },
        lock: { mode: 'pessimistic_write' },
      });
      if (!row) throw new NotFoundException('个人 AI 配置不存在');
      row.encryptedKey = null;
      row.hasKey = false;
      row.enabled = false;
      row.isDefault = false;
      row.deletedAt = new Date();
      row.version++;
      await repo.save(row);
      await this.audit(manager, userId, row.id, 'personal_removed');
    });
    return this.personalSettings(userId);
  }
  private validateUrl(value: string) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new BadRequestException('请输入有效的模型 API 地址');
    }
    const origins = (
      this.config.get<string>('AI_ALLOWED_ORIGINS') ||
      'http://127.0.0.1:11434,http://localhost:11434'
    )
      .split(',')
      .map((origin) => origin.trim());
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !origins.includes(url.origin)
    )
      throw new BadRequestException(
        '模型 API 来源未获授权，请在服务端 AI_ALLOWED_ORIGINS 配置精确来源',
      );
    return url.toString().replace(/\/+$/, '');
  }
  async schemaReady() {
    const runner = this.db.createQueryRunner();
    try {
      if (!(await runner.hasTable('ai_provider'))) return false;
      const requiredColumns = [
        'owner_user_id',
        'provider_code',
        'consent_version',
        'consent_at',
        'deleted_at',
        'default_slot',
      ];
      for (const column of requiredColumns) {
        if (!(await runner.hasColumn('ai_provider', column))) return false;
      }
      return true;
    } finally {
      await runner.release();
    }
  }
  private async requireSchema() {
    if (!(await this.schemaReady()))
      throw new ServiceUnavailableException('AI 服务商功能需要先执行数据库迁移');
  }
  async list() {
    await this.requireSchema();
    return {
      items: await this.db.getRepository(AiProviderEntity).find({
        where: { ownerUserId: IsNull() },
        order: { createdAt: 'DESC', id: 'ASC' },
      }),
    };
  }
  async availability(userId?: string) {
    if (!(await this.schemaReady())) return { ready: false, reason: 'MIGRATION_REQUIRED' };
    const repo = this.db.getRepository(AiProviderEntity);
    const personal = userId
      ? await repo.findOneBy({ ownerUserId: userId, isDefault: true, enabled: true })
      : null;
    const provider =
      personal ??
      (await repo.findOneBy({
        ownerUserId: IsNull(),
        isDefault: true,
        enabled: true,
      }));
    let ready = false;
    if (provider) {
      try {
        if (provider.ownerUserId)
          personalCloudModelUrl(provider.providerCode || '', provider.baseUrl);
        else privateModelUrl(this.validateUrl(provider.baseUrl));
        ready = true;
      } catch {
        ready = false;
      }
    }
    return {
      ready,
      model: ready ? provider?.model || null : null,
      reason: ready ? null : 'NO_DEFAULT_PROVIDER',
      personal: !!personal,
    };
  }
  async save(dto: SaveAiProviderDto, userId: string, id?: string) {
    await this.requireSchema();
    const baseUrl = this.validateUrl(dto.baseUrl);
    if (dto.apiKey && dto.clearKey) throw new BadRequestException('更新密钥和清除密钥不能同时执行');
    const providerId = id || randomUUID();
    const encryptedKey = dto.apiKey ? await this.vault.encrypt(providerId, dto.apiKey) : undefined;
    await this.db.transaction(async (manager) => {
      const repo = manager.getRepository(AiProviderEntity);
      const row = id
        ? await repo.findOne({
            where: { id, ownerUserId: IsNull() },
            lock: { mode: 'pessimistic_write' },
          })
        : repo.create({
            id: providerId,
            ownerUserId: null,
            providerCode: null,
            isDefault: false,
            version: 0,
            hasKey: false,
          });
      if (!row) throw new NotFoundException('模型服务商不存在');
      if (id && dto.expectedVersion !== row.version)
        throw new ConflictException('服务商配置已变化，请刷新后重试');
      for (const key of [
        'name',
        'model',
        'enabled',
        'temperature',
        'maxTokens',
        'tokenParameter',
        'includeUsage',
        'timeoutMs',
        'retries',
      ] as const)
        Object.assign(row, { [key]: dto[key] });
      row.baseUrl = baseUrl;
      row.version++;
      if (!row.enabled) row.isDefault = false;
      if (encryptedKey !== undefined || dto.clearKey) {
        row.encryptedKey = encryptedKey || null;
        row.hasKey = !!encryptedKey;
      }
      await repo.save(row);
      await this.audit(manager, userId, providerId, id ? 'updated' : 'created');
    });
    return this.db.getRepository(AiProviderEntity).findOneByOrFail({ id: providerId });
  }
  async setDefault(id: string, userId: string) {
    await this.requireSchema();
    await this.db.transaction(async (manager) => {
      // Serialize using existing provider rows; the unique generated slot is a second concurrency guard.
      const rows = await manager
        .getRepository(AiProviderEntity)
        .createQueryBuilder('p')
        .where('p.owner_user_id IS NULL')
        .setLock('pessimistic_write')
        .orderBy('p.id', 'ASC')
        .getMany();
      const row = rows.find((row) => row.id === id);
      if (!row) throw new NotFoundException('模型服务商不存在');
      if (!row.enabled) throw new ConflictException('请先启用模型服务商');
      await manager
        .getRepository(AiProviderEntity)
        .createQueryBuilder()
        .update()
        .set({ isDefault: false })
        .where('owner_user_id IS NULL AND is_default = 1')
        .execute();
      row.isDefault = true;
      row.version++;
      await manager.getRepository(AiProviderEntity).save(row);
      await this.audit(manager, userId, id, 'default_changed');
    });
    return this.db.getRepository(AiProviderEntity).findOneByOrFail({ id });
  }
  async getDefault(userId?: string) {
    await this.requireSchema();
    const repo = this.db.getRepository(AiProviderEntity);
    const personal = userId
      ? await repo.findOneBy({ ownerUserId: userId, isDefault: true, enabled: true })
      : null;
    const row =
      personal ??
      (await repo.findOneBy({
        ownerUserId: IsNull(),
        isDefault: true,
        enabled: true,
      }));
    if (!row) throw new ConflictException('请先在个人 AI 设置中配置并启用模型服务商');
    return row;
  }
  async test(id: string, userId: string) {
    const usage = await this.invoke(id, userId, [{ role: 'user', content: '请回复连接成功。' }]);
    return { success: true, ...usage };
  }
  async invoke(
    id: string,
    userId: string,
    messages: AiMessage[],
    onText?: (text: string) => Promise<void>,
    signal?: AbortSignal,
    runId?: string,
    options?: { maxTokens?: number },
  ): Promise<AiUsage> {
    await this.requireSchema();
    const provider = await this.db
      .getRepository(AiProviderEntity)
      .createQueryBuilder('p')
      .addSelect('p.encryptedKey')
      .where('p.id=:id AND p.enabled=1 AND (p.owner_user_id=:userId OR p.owner_user_id IS NULL)', {
        id,
        userId,
      })
      .getOne();
    if (!provider) throw new ConflictException('模型服务商不可用或不属于当前账号');
    const baseUrl = provider.ownerUserId
      ? personalCloudModelUrl(provider.providerCode || '', provider.baseUrl)
      : privateModelUrl(this.validateUrl(provider.baseUrl));
    const url = baseUrl + '/chat/completions';
    const key = provider.encryptedKey ? await this.vault.decrypt(id, provider.encryptedKey) : null;
    const started = Date.now();
    let attempts = 0;
    let emitted = false;
    let usage: AiUsage = { promptTokens: null, completionTokens: null, finishReason: null };
    let failure: string | null = null;
    try {
      for (;;) {
        attempts++;
        signal?.throwIfAborted();
        const timeout = AbortSignal.timeout(provider.timeoutMs);
        const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
        try {
          const body = {
            model: provider.model,
            messages,
            stream: !!onText,
            [provider.tokenParameter]: onText
              ? provider.maxTokens
              : Math.min(Math.max(options?.maxTokens ?? 16, 1), provider.maxTokens),
            ...(provider.temperature === null ||
            (provider.providerCode === 'deepseek' && /reasoner/i.test(provider.model))
              ? {}
              : { temperature: provider.temperature }),
            ...(onText && provider.includeUsage ? { stream_options: { include_usage: true } } : {}),
          };
          const response = await fetch(url, {
            method: 'POST',
            redirect: 'error',
            signal: combined,
            headers: {
              'Content-Type': 'application/json',
              ...(key ? { Authorization: 'Bearer ' + key } : {}),
            },
            body: JSON.stringify(body),
          });
          usage = await consumeCompletion(
            response,
            onText
              ? async (text) => {
                  emitted = true;
                  signal?.throwIfAborted();
                  await onText(text);
                }
              : undefined,
          );
          return usage;
        } catch (error) {
          if (signal?.aborted) throw new AiTransportError('CANCELLED');
          const normalized =
            error instanceof AiTransportError
              ? error
              : new AiTransportError(
                  timeout.aborted ? 'PROVIDER_TIMEOUT' : 'PROVIDER_NETWORK',
                  true,
                );
          if (emitted || !normalized.retryable || attempts > provider.retries) throw normalized;
          await new Promise<void>((resolveWait, reject) => {
            const abort = () => {
              clearTimeout(timer);
              reject(new AiTransportError('CANCELLED'));
            };
            const timer = setTimeout(() => {
              signal?.removeEventListener('abort', abort);
              resolveWait();
            }, attempts * 300);
            if (signal?.aborted) abort();
            else signal?.addEventListener('abort', abort, { once: true });
          });
        }
      }
    } catch (error) {
      failure = signal?.aborted
        ? 'CANCELLED'
        : error instanceof AiTransportError
          ? error.code
          : 'PROVIDER_FAILED';
      throw new AiTransportError(failure);
    } finally {
      await this.db.getRepository(AiCallLogEntity).insert({
        id: randomUUID(),
        providerId: id,
        userId,
        runId: runId || null,
        model: provider.model,
        purpose: runId ? 'ANSWER' : 'CONNECTION_TEST',
        status: failure === 'CANCELLED' ? 'CANCELLED' : failure ? 'FAILED' : 'SUCCESS',
        attempts,
        durationMs: Math.min(2_000_000_000, Date.now() - started),
        promptTokens: usage.promptTokens,
        completionTokens: usage.completionTokens,
        errorCode: failure,
      });
    }
  }
  async logs(query: AiLogQueryDto, userId: string) {
    await this.requireSchema();
    const repo = this.db.getRepository(AiCallLogEntity);
    const [items, total] = await repo.findAndCount({
      where: { userId },
      order: { createdAt: 'DESC', id: 'ASC' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    });
    const totals = await repo
      .createQueryBuilder('log')
      .select('COUNT(*)', 'calls')
      .addSelect('SUM(log.promptTokens)', 'promptTokens')
      .addSelect('SUM(log.completionTokens)', 'completionTokens')
      .addSelect('SUM(CASE WHEN log.promptTokens IS NULL THEN 1 ELSE 0 END)', 'unknownUsageCalls')
      .where('log.userId=:userId', { userId })
      .getRawOne();
    return { items, total, page: query.page, pageSize: query.pageSize, totals };
  }
  private async audit(manager: EntityManager, userId: string, id: string, action: string) {
    await manager.getRepository(OperationLogEntity).insert({
      userId,
      action: 'ai.provider.' + action,
      resourceType: 'ai_provider',
      resourceId: id,
      result: 'SUCCESS',
      summary: '模型服务商配置操作',
      metadata: { action },
    });
  }
}
