import {
  BadGatewayException,
  ForbiddenException,
  NotFoundException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { type JitwordConfiguration, missingJitwordCredentials } from '../config/jitword.config';
export const JITWORD_CONFIG = Symbol('JITWORD_CONFIG');
export const JITWORD_HTTP = Symbol('JITWORD_HTTP');
export interface AuthorizedDocumentGrant {
  actorId: string;
  displayName: string;
  docId: string;
  origin: string;
  canEdit: boolean;
}
@Injectable()
export class JitwordClient {
  private readonly logger = new Logger(JitwordClient.name);
  constructor(
    @Inject(JITWORD_CONFIG) private readonly config: JitwordConfiguration,
    @Inject(JITWORD_HTTP) private readonly transport: typeof fetch,
  ) {}
  private requireCredentials() {
    if (missingJitwordCredentials(this.config).length)
      throw new ServiceUnavailableException('协同文档服务凭据尚未配置');
  }
  private requireConfigured() {
    if (!this.config.enabled) throw new ServiceUnavailableException('协同文档授权当前未启用');
    this.requireCredentials();
  }
  canRevokeSessions(): boolean {
    return missingJitwordCredentials(this.config).length === 0;
  }
  status() {
    const missing = missingJitwordCredentials(this.config);
    const ticketIssuanceEnabled = this.config.enabled && missing.length === 0;
    return {
      status: missing.length
        ? 'UNCONFIGURED'
        : !this.config.enabled
          ? 'DISABLED'
          : 'READY_FOR_LIVE_TEST',
      missingEnvironmentVariables: missing,
      sdkChannel: 'v1',
      liveIntegrationVerified: false,
      ticketIssuanceEnabled,
      tenantKey: this.config.tenantKey || null,
      providerKey: this.config.providerKey || null,
      editorUrl: this.config.editorUrl,
      apiBaseUrl: this.config.apiBaseUrl,
      sdkUrl: this.config.sdkUrl,
      pending: [
        'Webhook 完整签名与事件载荷契约',
        '服务端指定版本正文、导出与段落定位接口',
        '真实编辑、只读、跨账号与撤权联调',
      ],
    };
  }
  private async request(path: string, body: object, allowDisabled = false): Promise<unknown> {
    if (allowDisabled) this.requireCredentials();
    else this.requireConfigured();
    try {
      const response = await this.transport(this.config.apiBaseUrl + path, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(this.config.timeoutMs),
        headers: {
          'Content-Type': 'application/json',
          'X-Embed-Client-Secret': this.config.clientSecret,
        },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const raw = await response
          .clone()
          .text()
          .catch(() => 'Response unavailable');
        const detail = raw
          .replaceAll(this.config.clientSecret, '[redacted]')
          .replace(/("(?:ticket|token|secret|clientSecret)"\s*:\s*")[^"]*/gi, '$1[redacted]')
          .slice(0, 1000);
        const context = body as {
          externalSubject?: string;
          document?: { docId?: string };
          permission?: { role?: string };
        };
        this.logger.warn({
          stage: path,
          status: response.status,
          response: detail,
          userId: context.externalSubject,
          documentId: context.document?.docId,
          permission: context.permission?.role,
        });
      }
      if (response.status === 404) throw new NotFoundException('在线文档不存在，请重新导入附件。');
      if (response.status === 403)
        throw new ForbiddenException(
          '当前账号没有访问此在线文档的权限，请联系管理员核对文档授权。',
        );
      if (response.status === 401)
        throw new ServiceUnavailableException('在线文档服务授权配置已失效，请联系管理员。');
      if (!response.ok) throw new Error('Upstream rejected');
      const payload = (await response.json()) as { code?: number; data?: unknown };
      if (payload.code !== 200) throw new Error('Invalid upstream envelope');
      return payload.data;
    } catch (cause) {
      if (cause instanceof HttpException) throw cause;
      throw new BadGatewayException('在线文档服务暂时不可用，请稍后重试。');
    }
  }
  /** Internal adapter. Public ticket issuance is only exposed through the CRM binding ACL service. */
  async issueTicket(grant: AuthorizedDocumentGrant) {
    this.requireConfigured();
    if (!this.config.allowedOrigins.includes(grant.origin))
      throw new ForbiddenException('当前页面来源未获文档服务授权');
    if (!grant.actorId || !grant.docId) throw new ForbiddenException('缺少已授权的业务文档上下文');
    const scopes = grant.canEdit
      ? ['document:read', 'document:edit', 'comment:write']
      : ['document:read'];
    const sessionExpiresAt = new Date(
      Date.now() + this.config.sessionTtlSeconds * 1000,
    ).toISOString();
    const result = (await this.request('/embed/tickets', {
      tenantKey: this.config.tenantKey,
      providerKey: this.config.providerKey,
      externalSubject: grant.actorId,
      user: { displayName: grant.displayName },
      document: { docId: grant.docId },
      permission: { authority: 'host', role: grant.canEdit ? 'editor' : 'viewer', scopes },
      origin: grant.origin,
      expiresIn: this.config.ticketTtlSeconds,
      sessionExpiresAt,
      ui: { readonly: !grant.canEdit },
    })) as {
      ticket?: unknown;
      jti?: unknown;
      expiresIn?: unknown;
      sessionExpiresAt?: unknown;
      authority?: unknown;
      scopes?: unknown;
      docId?: unknown;
      origin?: unknown;
    };

    const responseScopes = Array.isArray(result?.scopes) ? result.scopes : [];
    const validScopes =
      responseScopes.length === scopes.length &&
      responseScopes.every((scope) => typeof scope === 'string' && scopes.includes(scope)) &&
      new Set(responseScopes).size === scopes.length &&
      scopes.every((scope) => responseScopes.includes(scope));

    // The real v1 service returns epoch milliseconds; older fixtures return ISO.
    // Both must acknowledge exactly the host-requested hard cutoff.
    const responseExpiry =
      typeof result?.sessionExpiresAt === 'number'
        ? Number.isSafeInteger(result.sessionExpiresAt)
          ? result.sessionExpiresAt
          : NaN
        : typeof result?.sessionExpiresAt === 'string'
          ? Date.parse(result.sessionExpiresAt)
          : NaN;
    const validResponse =
      typeof result?.ticket === 'string' &&
      !!result.ticket &&
      typeof result.jti === 'string' &&
      /^[A-Za-z0-9_-]{1,200}$/.test(result.jti) &&
      typeof result.expiresIn === 'number' &&
      Number.isInteger(result.expiresIn) &&
      result.expiresIn <= this.config.ticketTtlSeconds &&
      result.expiresIn >= 60 &&
      result.expiresIn <= 300 &&
      Number.isFinite(responseExpiry) &&
      responseExpiry === Date.parse(sessionExpiresAt) &&
      result.authority === 'host' &&
      result.docId === grant.docId &&
      result.origin === grant.origin &&
      validScopes;

    if (!validResponse) {
      // A remote ticket may already exist. Never deliver it when the provider
      // did not confirm the requested host authority, document, origin or scopes.
      // Best-effort revoke is safe because the ticket has not left this server.
      if (typeof result?.jti === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(result.jti)) {
        await this.revokeSession(result.jti).catch(() => undefined);
      }
      throw new BadGatewayException('协同文档授权响应不完整或与申请权限不一致，已拒绝访问');
    }

    return {
      ticket: result.ticket as string,
      jti: result.jti as string,
      expiresIn: result.expiresIn as number,
      sessionExpiresAt: new Date(responseExpiry).toISOString(),
    };
  }
  async createDocument(input: { actorId: string; name: string; origin: string }) {
    this.requireConfigured();
    if (!this.config.allowedOrigins.includes(input.origin))
      throw new ForbiddenException('请从已授权的 CRM 网站创建协同文档');
    if (!input.actorId || !input.name.trim()) throw new ForbiddenException('缺少文档创建上下文');
    // No automatic retry: the public API does not document a creation idempotency key.
    const result = (await this.request('/embed/documents', {
      type: 'document',
      name: input.name,
      externalSubject: input.actorId,
      tenantKey: this.config.tenantKey,
      providerKey: this.config.providerKey,
      permission: { authority: 'host' },
    })) as { docId?: unknown };
    if (
      typeof result?.docId !== 'string' ||
      !result.docId ||
      result.docId.length > 191 ||
      [...result.docId].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
    )
      throw new BadGatewayException('协同文档创建结果不完整，请联系管理员核对后再试');
    return { docId: result.docId };
  }

  async revokeSession(jti: string) {
    if (!/^[A-Za-z0-9_-]{1,200}$/.test(jti)) throw new ForbiddenException('无效的文档会话标识');
    await this.request('/embed/tickets/' + encodeURIComponent(jti) + '/revoke', {}, true);
  }
  /** Adapted from JitArchives exportDocument and MedDoc exportPersistedDocx.
   * Ticket is issued and persisted by CRM's current-user ACL/session service.
   * It is never accepted from a public request or exposed in snapshot metadata.
   */
  async exportDocx(input: { ticket: string; docId: string; origin: string }): Promise<Buffer> {
    this.requireConfigured();
    if (!this.config.allowedOrigins.includes(input.origin))
      throw new ForbiddenException('页面来源未获授权');
    try {
      const session = await this.transport(this.config.apiBaseUrl + '/embed/session', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(this.config.timeoutMs),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticket: input.ticket, origin: input.origin }),
      });
      const payload = (await session.json()) as { code?: number; data?: { token?: unknown } };
      if (
        !session.ok ||
        payload.code !== 200 ||
        typeof payload.data?.token !== 'string' ||
        !payload.data.token
      )
        throw Error('Invalid session');
      const sessionToken = payload.data.token;
      const download = () =>
        this.transport(this.config.apiBaseUrl + '/export/docx/' + encodeURIComponent(input.docId), {
          method: 'GET',
          redirect: 'error',
          signal: AbortSignal.timeout(this.config.timeoutMs),
          headers: { Authorization: 'Bearer ' + sessionToken },
        });
      // The native SDK save acknowledgement can precede the persisted export.
      // Retry only documented-style not-yet-visible read responses, never a create
      // or the one-use ticket exchange; authorization failures remain fail-closed.
      let response = await download();
      for (
        let attempt = 0;
        !response.ok && [404, 409, 425].includes(response.status) && attempt < 20;
        attempt++
      ) {
        await response.body?.cancel();
        await new Promise((resolve) => setTimeout(resolve, 1000));
        response = await download();
      }
      const max = 10 * 1024 * 1024;
      if (!response.ok || !response.body) throw Error('No export');
      if (Number(response.headers.get('content-length')) > max) {
        await response.body.cancel();
        throw Error('Oversized');
      }
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > max) {
            await reader.cancel();
            throw Error('Oversized');
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      if (!size) throw Error('Empty');
      return Buffer.concat(chunks, size);
    } catch {
      throw new BadGatewayException('正文导出未完成，请稍后重新核验保存状态');
    }
  }

  /**
   * Render the current editor's ProseMirror document into a DOCX.
   * This is the documented/verified POST /export/docx path: send content only,
   * never docId, ticket, tenant secret or an impersonated externalSubject.
   * The caller must first authorize the CRM binding and persist the exact content snapshot.
   */
  async renderDocx(input: { content: unknown; fileName: string; origin: string }): Promise<Buffer> {
    this.requireConfigured();
    if (!this.config.allowedOrigins.includes(input.origin))
      throw new ForbiddenException('\u9875\u9762\u6765\u6e90\u672a\u83b7\u6388\u6743');
    if (
      !input.content ||
      typeof input.content !== 'object' ||
      Array.isArray(input.content) ||
      (input.content as { type?: unknown }).type !== 'doc'
    )
      throw new BadGatewayException(
        '\u7f16\u8f91\u5668\u8fd4\u56de\u7684\u6b63\u6587\u7ed3\u6784\u65e0\u6548\uff0c\u672a\u751f\u6210 CRM \u7248\u672c',
      );
    if (!/^[A-Za-z0-9._-]{1,120}\.docx$/i.test(input.fileName))
      throw new BadGatewayException(
        '\u6b63\u6587\u6587\u4ef6\u540d\u65e0\u6548\uff0c\u672a\u751f\u6210 CRM \u7248\u672c',
      );
    const body = JSON.stringify({ content: input.content, filename: input.fileName });
    if (Buffer.byteLength(body, 'utf8') > 8 * 1024 * 1024)
      throw new BadGatewayException(
        '\u6b63\u6587\u5185\u5bb9\u8d85\u8fc7\u5b89\u5168\u9650\u5236\uff0c\u672a\u751f\u6210 CRM \u7248\u672c',
      );
    try {
      const response = await this.transport(this.config.apiBaseUrl + '/export/docx', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(this.config.timeoutMs),
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      const max = 10 * 1024 * 1024;
      if (!response.ok || !response.body) {
        const detail = await response
          .clone()
          .text()
          .catch(() => '');
        this.logger.warn({
          stage: 'jitword.render-docx',
          status: response.status,
          detail: detail.slice(0, 160),
        });
        throw new Error('Renderer rejected the document');
      }
      if (Number(response.headers.get('content-length')) > max) {
        await response.body.cancel();
        throw new Error('Rendered document exceeds the size limit');
      }
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > max) {
            await reader.cancel();
            throw new Error('Rendered document exceeds the size limit');
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      if (!size) throw new Error('Renderer returned an empty document');
      return Buffer.concat(chunks, size);
    } catch (cause) {
      if (cause instanceof HttpException) throw cause;
      this.logger.warn({
        stage: 'jitword.render-docx',
        message: cause instanceof Error ? cause.message.slice(0, 160) : 'unknown',
      });
      throw new BadGatewayException(
        'JitWord \u6b63\u6587\u6e32\u67d3\u5931\u8d25\uff0c\u8bf7\u7a0d\u540e\u91cd\u8bd5\uff1bCRM \u5c1a\u672a\u751f\u6210\u6b63\u5f0f\u7248\u672c',
      );
    }
  }

  /** Official page does not specify the canonical signing input or revision content endpoint. Fail closed. */
  getRevisionContent(): never {
    throw new ServiceUnavailableException('文档正文与版本协议尚未确认，暂不能获取正文');
  }
  verifyWebhook(): never {
    throw new ServiceUnavailableException('Webhook 完整验签协议尚未确认，暂不接收事件');
  }
}
