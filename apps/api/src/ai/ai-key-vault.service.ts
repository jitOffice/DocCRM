import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { AiProviderEntity } from './ai-provider.entity';

@Injectable()
export class AiKeyVaultService {
  constructor(
    private readonly config: ConfigService,
    private readonly db: DataSource,
  ) {}
  private async key() {
    const configured = this.config.get<string>('AI_ENCRYPTION_KEY');
    if (configured) {
      if (!/^[a-f0-9]{64}$/i.test(configured))
        throw new ServiceUnavailableException('AI 密钥加密配置无效');
      return Buffer.from(configured, 'hex');
    }
    const path = resolve(
      this.config.get<string>('AI_KEY_FILE') ||
        resolve(__dirname, '../../../../var/keys/ai-provider.key'),
    );
    let bytes: Buffer;
    try {
      bytes = await readFile(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
        throw new ServiceUnavailableException('AI 密钥文件不可读');
      if (await this.db.getRepository(AiProviderEntity).existsBy({ hasKey: true }))
        throw new ServiceUnavailableException('AI 加密主密钥丢失，请恢复备份');
      await mkdir(dirname(path), { recursive: true });
      try {
        await writeFile(path, randomBytes(32), { flag: 'wx', mode: 0o600 });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST')
          throw new ServiceUnavailableException('AI 密钥文件不可写');
      }
      bytes = await readFile(path);
    }
    if (bytes.length !== 32) throw new ServiceUnavailableException('AI 密钥文件无效');
    return bytes;
  }
  async encrypt(providerId: string, value: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', await this.key(), iv);
    cipher.setAAD(Buffer.from(providerId));
    const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return [iv, cipher.getAuthTag(), encrypted]
      .map((bytes) => bytes.toString('base64url'))
      .join('.');
  }
  async decrypt(providerId: string, value: string) {
    const key = await this.key();
    try {
      const [iv, tag, bytes] = value.split('.').map((part) => Buffer.from(part, 'base64url'));
      const cipher = createDecipheriv('aes-256-gcm', key, iv);
      cipher.setAuthTag(tag);
      cipher.setAAD(Buffer.from(providerId));
      return Buffer.concat([cipher.update(bytes), cipher.final()]).toString('utf8');
    } catch {
      throw new ServiceUnavailableException('AI 服务商密钥无法解密，请检查主密钥');
    }
  }
}
