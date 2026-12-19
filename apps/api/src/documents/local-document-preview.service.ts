import {
  ConflictException,
  ForbiddenException,
  GoneException,
  Inject,
  Injectable,
  NotFoundException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.module';
import { LocalDocumentsService } from './local-documents.service';
import { LocalDocumentPreviewDto } from './local-document-preview.dto';
import { classifyPreview } from './preview-format';

export const PREVIEW_TTL_SECONDS = 120;
const SDK_URL = 'https://jitword.com/preview_sdk/file-preview.bundle.js';
interface Grant {
  userId: string;
  id: string;
  sha256: string;
  version: number;
  businessType: string;
  businessId: string;
  expiresAt: number;
}

@Injectable()
export class LocalDocumentPreviewService {
  constructor(
    private readonly documents: LocalDocumentsService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  private key(token: string) {
    return 'doccrm:attachment-preview:' + createHash('sha256').update(token).digest('hex');
  }

  async authorize(id: string, scope: LocalDocumentPreviewDto, userId: string) {
    // Uses the exact attachment UUID, including historical versions; no latest-version lookup.
    const { document, bytes } = await this.documents.download(id, userId);
    if (document.businessType !== scope.businessType || document.businessId !== scope.businessId)
      throw new NotFoundException('文档不存在或无权查看');
    if (document.version !== scope.version)
      throw new ConflictException('附件版本信息已变化，请刷新列表后重试');
    const format = classifyPreview(bytes, document.originalName);
    const token = randomBytes(32).toString('base64url');
    const expiresAt = Date.now() + PREVIEW_TTL_SECONDS * 1000;
    const grant: Grant = {
      userId,
      id,
      sha256: document.sha256,
      version: document.version,
      businessType: document.businessType,
      businessId: document.businessId,
      expiresAt,
    };
    await this.redis.set(this.key(token), JSON.stringify(grant), 'EX', PREVIEW_TTL_SECONDS);
    return {
      token,
      expiresAt: new Date(expiresAt).toISOString(),
      document: {
        id,
        name: document.name,
        originalName: document.originalName,
        version: document.version,
        byteSize: bytes.length,
        extension: format.extension,
        delivery: format.delivery,
        mimeType: format.mimeType,
      },
      // Preview SDK is independent of the collaborative editor and requires no vendor ticket.
      sdkUrl: SDK_URL,
    };
  }

  async file(id: string, token: string | undefined, userId: string) {
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token))
      throw new GoneException('预览凭证无效或已过期，请重新打开预览');
    const raw = await this.redis.get(this.key(token));
    if (!raw) throw new GoneException('预览凭证已过期，请重新打开预览');
    const grant = JSON.parse(raw) as Grant;
    if (grant.expiresAt <= Date.now()) throw new GoneException('预览凭证已过期，请重新打开预览');
    if (grant.userId !== userId || grant.id !== id)
      throw new ForbiddenException('没有查看此附件的权限，请重新打开预览');
    // Re-authorize against current DocCRM business permissions, even with an unexpired token.
    const { document, bytes } = await this.documents.download(id, userId);
    if (
      document.sha256 !== grant.sha256 ||
      document.version !== grant.version ||
      document.businessId !== grant.businessId ||
      document.businessType !== grant.businessType
    )
      throw new ConflictException('附件信息已变化，请刷新列表后重新预览');
    const format = classifyPreview(bytes, document.originalName);
    if (!format.mimeType)
      throw new UnsupportedMediaTypeException('该格式暂不支持在线预览，请下载原始附件查看');
    return { document, bytes, format };
  }
}
