import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bull';
import { ConfigService } from '@nestjs/config';
import type { Queue } from 'bull';
import { DataSource, In, LessThan, type EntityManager } from 'typeorm';
import { mkdir, readFile, writeFile, unlink, readdir, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { OperationLogEntity } from '../database/entities/operation-log.entity';
import { DocumentBindingsService } from './document-bindings.service';
import { BusinessDocumentBindingEntity } from './business-document-binding.entity';
import { JitwordClient } from '../jitword/jitword.client';
import { JitwordSessionService } from '../jitword/jitword-session.service';
import {
  DocumentComment,
  DocumentSaveRequest,
  DocumentSaveState,
  DocumentSnapshot,
} from './document-snapshot.entity';
import type { SaveSnapshotDto, SnapshotCommentDto } from './document-snapshot.dto';
import {
  comparableText,
  diffLines,
  inspectSnapshot,
  parseEditorContentJson,
  sha256,
} from './snapshot-content';
import { notify } from '../notifications/writer';

export const SNAPSHOT_QUEUE = 'crm-document-snapshots';
const MAX_ATTEMPTS = 5;
const terminal = (status: string) => ['PERSISTED', 'SUPERSEDED'].includes(status);

/** No unsigned webhook endpoint. A future adapter must verify the vendor's real
 * protocol before producing trusted save evidence; client callbacks are observations. */
export interface VerifiedSaveWebhookAdapter {
  verify(rawBody: Buffer, headers: Readonly<Record<string, string>>): Promise<unknown>;
}

@Injectable()
export class DocumentSnapshotsService implements OnModuleInit, OnModuleDestroy {
  private readonly storage: string;
  private timer?: ReturnType<typeof setInterval>;
  private recovering = false;
  constructor(
    private readonly db: DataSource,
    private readonly bindings: DocumentBindingsService,
    private readonly jitword: JitwordClient,
    private readonly sessions: JitwordSessionService,
    config: ConfigService,
    @InjectQueue(SNAPSHOT_QUEUE) private readonly queue: Queue,
  ) {
    this.storage = resolve(
      config.get<string>('DOCUMENT_STORAGE_DIR') || resolve(__dirname, '../../../../var/documents'),
      'crm-snapshots',
    );
  }

  async onModuleInit() {
    // Recovery is periodic: queue loss never loses the MySQL request. Do not
    // contact the vendor during boot when JitWord is disabled.
    if (!this.jitword.status().ticketIssuanceEnabled) return;
    await this.recover().catch(() => undefined);
    this.timer = setInterval(() => {
      void this.recover().catch(() => undefined);
    }, 30000);
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private path(id: string) {
    if (!/^[a-f0-9-]{36}$/i.test(id)) throw new BadRequestException('快照标识无效');
    return resolve(this.storage, id + '.docx');
  }
  private async schema() {
    const runner = this.db.createQueryRunner();
    try {
      for (const table of [
        'crm_document_save_state',
        'crm_document_save_request',
        'crm_document_snapshot',
        'crm_document_comment',
      ]) {
        if (!(await runner.hasTable(table)))
          throw new ServiceUnavailableException('正文快照功能需先完成数据库更新');
      }
      if (!(await runner.hasColumn('crm_document_save_request', 'content_json')))
        throw new ServiceUnavailableException(
          '\\u6b63\\u6587\\u5feb\\u7167\\u529f\\u80fd\\u9700\\u5148\\u5b8c\\u6210\\u6570\\u636e\\u5e93\\u66f4\\u65b0',
        );
    } finally {
      await runner.release();
    }
  }
  private publicRequest(r: DocumentSaveRequest) {
    return {
      id: r.id,
      seq: r.seq,
      status: r.status,
      attempts: r.attempts,
      version: r.version || null,
      errorCode: r.errorCode,
      watermarkSource: 'CRM_REQUEST_SEQUENCE',
      vendorSaveSeq: null,
      editorSaved: 'CLIENT_OBSERVATION_ONLY',
      bodyRetrieved: r.status === 'PERSISTED',
      bodyPersisted: r.status === 'PERSISTED',
    };
  }
  private audit(
    m: EntityManager,
    bindingId: string,
    actor: string,
    action: string,
    metadata: Record<string, unknown> = {},
  ) {
    return m.getRepository(OperationLogEntity).save(
      Object.assign(new OperationLogEntity(), {
        userId: actor,
        action: 'document.snapshot.' + action,
        resourceType: 'business_document_binding',
        resourceId: bindingId,
        result: action === 'failed' ? 'FAILURE' : 'SUCCESS',
        summary: '正文快照：' + action,
        metadata,
      }),
    );
  }
  private async lockBinding(m: EntityManager, id: string, allowArchived = false) {
    const binding = await m
      .getRepository(BusinessDocumentBindingEntity)
      .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!binding || (!allowArchived && binding.status !== 'ACTIVE'))
      throw new NotFoundException('文档关联不存在或已解除');
    return binding;
  }
  private async state(m: EntityManager, bindingId: string) {
    const repo = m.getRepository(DocumentSaveState);
    return (
      (await repo.findOneBy({ bindingId })) ??
      repo.create({ bindingId, requestedSeq: 0, persistedSeq: 0, currentVersion: 0 })
    );
  }
  async request(
    bindingId: string,
    actorId: string,
    displayName: string,
    origin: string | undefined,
    dto: SaveSnapshotDto,
  ) {
    await this.schema();
    if (!this.jitword.status().ticketIssuanceEnabled)
      throw new ServiceUnavailableException('协同文档当前未启用，暂不能核验正文');
    if (!origin) throw new ForbiddenException('请从已授权的网站保存正文');
    await this.bindings.authorizeSnapshot(bindingId, actorId, true);
    const contentJson = dto.contentJson?.trim() || null;
    const parsedContent = contentJson ? parseEditorContentJson(contentJson) : null;
    const expectedText = parsedContent?.text ?? dto.expectedText;
    if (parsedContent && comparableText(expectedText) !== comparableText(dto.expectedText))
      throw new BadRequestException('???????????????????');
    const row = await this.db.transaction(async (m) => {
      await this.lockBinding(m, bindingId);
      const repo = m.getRepository(DocumentSaveRequest);
      const existing = await repo.findOneBy({ bindingId, eventKey: dto.eventKey });
      if (existing) {
        if (
          existing.actorId !== actorId ||
          existing.expectedText !== expectedText ||
          (existing.contentJson ?? null) !== contentJson ||
          existing.origin !== origin
        )
          throw new ConflictException('保存标识已用于其他内容');
        return existing;
      }
      const state = await this.state(m, bindingId);
      state.requestedSeq++;
      await m.getRepository(DocumentSaveState).save(state);
      const request = await repo.save(
        repo.create({
          id: randomUUID(),
          bindingId,
          eventKey: dto.eventKey,
          seq: state.requestedSeq,
          actorId,
          displayName,
          origin,
          expectedText,
          contentJson,
          status: 'PENDING',
          attempts: 0,
          leaseToken: null,
          version: 0,
          errorCode: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
      );
      await this.audit(m, bindingId, actorId, 'requested', {
        requestId: request.id,
        seq: request.seq,
      });
      return request;
    });
    await this.schedule(row);
    return this.publicRequest(row);
  }
  private async schedule(r: DocumentSaveRequest) {
    if (terminal(r.status) || r.attempts >= MAX_ATTEMPTS) return;
    try {
      await this.queue.add(
        'persist',
        { id: r.id },
        {
          jobId: r.id + '-' + r.attempts,
          attempts: MAX_ATTEMPTS,
          backoff: { type: 'exponential', delay: 3000 },
          removeOnComplete: true,
          removeOnFail: true,
        },
      );
    } catch {
      /* MySQL is the durable outbox; periodic recovery retries enqueue. */
    }
  }
  async recover() {
    if (this.recovering || !this.jitword.status().ticketIssuanceEnabled) return;
    this.recovering = true;
    try {
      await this.schema();
      const rows = await this.db.getRepository(DocumentSaveRequest).find({
        where: {
          status: In(['PENDING', 'PROCESSING', 'FAILED']),
          attempts: LessThan(MAX_ATTEMPTS),
        },
        order: { updatedAt: 'ASC' },
        take: 100,
      });
      for (const row of rows) {
        if (row.status === 'PROCESSING' && Date.now() - row.updatedAt.getTime() < 120000) continue;
        await this.schedule(row);
      }
      await this.cleanupOrphans();
    } finally {
      this.recovering = false;
    }
  }
  private async cleanupOrphans() {
    const files = await readdir(this.storage, { withFileTypes: true }).catch(() => []);
    for (const file of files) {
      if (!file.isFile() || !/^[a-f0-9-]{36}\.docx$/i.test(file.name)) continue;
      const id = file.name.slice(0, -5),
        path = this.path(id);
      const info = await stat(path).catch(() => null);
      if (!info || Date.now() - info.mtimeMs < 86400000) continue;
      if (!(await this.db.getRepository(DocumentSnapshot).findOneBy({ id })))
        await unlink(path).catch(() => undefined);
    }
  }
  async process(id: string) {
    // Lock and fence the CRM sequence. Duplicate workers can export but only one
    // commits; old jobs cannot replace a newer request or restored current version.
    const initial = await this.db.getRepository(DocumentSaveRequest).findOneBy({ id });
    if (!initial || terminal(initial.status)) return;
    if (!this.jitword.status().ticketIssuanceEnabled) return;
    const claimed = await this.db.transaction(async (m) => {
      const binding = await this.lockBinding(m, initial.bindingId, true);
      const repo = m.getRepository(DocumentSaveRequest);
      const r = await repo.findOneByOrFail({ id });
      if (terminal(r.status) || r.attempts >= MAX_ATTEMPTS) return null;
      if (binding.status !== 'ACTIVE') {
        r.status = 'SUPERSEDED';
        r.updatedAt = new Date();
        await repo.save(r);
        return null;
      }
      // Reclaim after two minutes. A unique token fences late workers even if
      // an upstream operation takes longer than the lease.
      if (r.status === 'PROCESSING' && Date.now() - r.updatedAt.getTime() < 120000) return null;
      const state = await this.state(m, r.bindingId);
      if (r.seq !== state.requestedSeq) {
        r.status = 'SUPERSEDED';
        r.updatedAt = new Date();
        await repo.save(r);
        return null;
      }
      r.status = 'PROCESSING';
      r.attempts++;
      r.leaseToken = randomUUID();
      r.updatedAt = new Date();
      await repo.save(r);
      return r;
    });
    if (!claimed) return;
    let fileId: string | undefined;
    let sessionId: string | undefined;
    try {
      const binding = await this.bindings.authorizeSnapshot(
        claimed.bindingId,
        claimed.actorId,
        true,
      );
      let snapshotBytes: Buffer;
      let snapshotSource = 'SERVER_EXPORT_VERIFIED';
      if (claimed.contentJson) {
        const parsed = parseEditorContentJson(claimed.contentJson);
        let serverExport: Buffer | null = null;
        // Prefer the persisted JitWord export when the current user can retrieve it.
        // Some tenants restrict GET /export/docx/{docId} to the document creator;
        // otherwise render the exact CRM-authorized editor JSON through POST /export/docx.
        try {
          const issued = await this.bindings.issueExportSession(
            binding.id,
            claimed.actorId,
            claimed.displayName,
            claimed.origin,
          );
          sessionId = issued.sessionId;
          const first = await this.jitword.exportDocx({
            ticket: issued.ticket,
            docId: binding.docId,
            origin: claimed.origin,
          });
          const firstProof = inspectSnapshot(first);
          if (comparableText(firstProof.text) === comparableText(claimed.expectedText)) {
            await this.sessions.revokeOwnSession(binding.id, sessionId, claimed.actorId);
            sessionId = undefined;
            await new Promise((resolve) => setTimeout(resolve, 400));
            const secondSession = await this.bindings.issueExportSession(
              binding.id,
              claimed.actorId,
              claimed.displayName,
              claimed.origin,
            );
            sessionId = secondSession.sessionId;
            const second = await this.jitword.exportDocx({
              ticket: secondSession.ticket,
              docId: binding.docId,
              origin: claimed.origin,
            });
            const secondProof = inspectSnapshot(second);
            if (
              firstProof.bodyHash === secondProof.bodyHash &&
              comparableText(secondProof.text) === comparableText(claimed.expectedText)
            )
              serverExport = second;
          }
        } catch {
          // Never impersonate the JitWord creator. Fall back to the authorized editor payload.
          serverExport = null;
        }
        if (serverExport) {
          snapshotBytes = serverExport;
        } else {
          if (sessionId) {
            await this.sessions.revokeOwnSession(binding.id, sessionId, claimed.actorId);
            sessionId = undefined;
          }
          snapshotBytes = await this.jitword.renderDocx({
            content: parsed.document,
            fileName: 'DocCRM-' + binding.id + '.docx',
            origin: claimed.origin,
          });
          const renderedProof = inspectSnapshot(snapshotBytes);
          if (
            comparableText(renderedProof.text) !== comparableText(parsed.text) ||
            comparableText(renderedProof.text) !== comparableText(claimed.expectedText)
          )
            throw new ConflictException(
              'Editor content and rendered DOCX differ; no version was created',
            );
          snapshotSource = 'EDITOR_CONTENT_RENDERED';
        }
      } else {
        // Legacy requests without editor JSON retain the original server-export-only contract.
        const issued = await this.bindings.issueExportSession(
          binding.id,
          claimed.actorId,
          claimed.displayName,
          claimed.origin,
        );
        sessionId = issued.sessionId;
        const first = await this.jitword.exportDocx({
          ticket: issued.ticket,
          docId: binding.docId,
          origin: claimed.origin,
        });
        const a = inspectSnapshot(first);
        if (comparableText(a.text) !== comparableText(claimed.expectedText))
          throw new ConflictException('???????????');
        await this.sessions.revokeOwnSession(binding.id, sessionId, claimed.actorId);
        sessionId = undefined;
        await new Promise((resolve) => setTimeout(resolve, 400));
        const secondSession = await this.bindings.issueExportSession(
          binding.id,
          claimed.actorId,
          claimed.displayName,
          claimed.origin,
        );
        sessionId = secondSession.sessionId;
        const second = await this.jitword.exportDocx({
          ticket: secondSession.ticket,
          docId: binding.docId,
          origin: claimed.origin,
        });
        const b = inspectSnapshot(second);
        if (
          a.bodyHash !== b.bodyHash ||
          comparableText(b.text) !== comparableText(claimed.expectedText)
        )
          throw new ConflictException('???????????');
        snapshotBytes = second;
      }
      const b = inspectSnapshot(snapshotBytes);
      await this.bindings.authorizeSnapshot(binding.id, claimed.actorId, true);
      fileId = randomUUID();
      await mkdir(this.storage, { recursive: true });
      await writeFile(this.path(fileId), snapshotBytes, { flag: 'wx', mode: 0o600 });
      const committed = await this.db.transaction(async (m) => {
        await this.lockBinding(m, binding.id);
        await this.bindings.authorizeSnapshot(binding.id, claimed.actorId, true);
        const repo = m.getRepository(DocumentSaveRequest);
        const r = await repo.findOneByOrFail({ id });
        if (r.status !== 'PROCESSING' || r.leaseToken !== claimed.leaseToken) return false;
        const state = await this.state(m, binding.id);
        if (r.seq !== state.requestedSeq) {
          r.status = 'SUPERSEDED';
          r.updatedAt = new Date();
          await repo.save(r);
          return false;
        }
        const latest = state.currentVersion
          ? await m
              .getRepository(DocumentSnapshot)
              .findOneBy({ bindingId: binding.id, version: state.currentVersion })
          : null;
        if (latest) {
          const previous = await this.read(binding.id, latest.id);
          if (previous.content.bodyHash === b.bodyHash) {
            state.persistedSeq = r.seq;
            await m.getRepository(DocumentSaveState).save(state);
            r.status = 'PERSISTED';
            r.version = latest.version;
            r.errorCode = null;
            r.updatedAt = new Date();
            await repo.save(r);
            await this.audit(m, binding.id, r.actorId, 'unchanged', {
              requestId: id,
              version: r.version,
            });
            return false;
          }
        }
        state.currentVersion++;
        await m.getRepository(DocumentSnapshot).save({
          id: fileId!,
          bindingId: binding.id,
          version: state.currentVersion,
          requestId: id,
          sha256: b.sha256,
          byteSize: b.byteSize,
          source: snapshotSource,
          restoredFrom: null,
          createdBy: r.actorId,
          createdByName: r.displayName,
          createdAt: new Date(),
        });
        state.persistedSeq = r.seq;
        await m.getRepository(DocumentSaveState).save(state);
        r.status = 'PERSISTED';
        r.version = state.currentVersion;
        r.errorCode = null;
        r.updatedAt = new Date();
        await repo.save(r);
        await this.audit(m, binding.id, r.actorId, 'created', {
          version: r.version,
          sha256: b.sha256,
          requestId: id,
          vendorRevision: null,
        });
        return true;
      });
      if (committed) fileId = undefined;
    } catch {
      // Fixed, business-safe error codes; never persist a vendor token or body.
      await this.db.transaction(async (m) => {
        await this.lockBinding(m, claimed.bindingId, true);
        const repo = m.getRepository(DocumentSaveRequest);
        const r = await repo.findOneByOrFail({ id });
        if (r.status === 'PROCESSING' && r.leaseToken === claimed.leaseToken) {
          r.status = 'FAILED';
          r.errorCode = 'SAVE_NOT_CONFIRMED';
          r.updatedAt = new Date();
          await repo.save(r);
          await this.audit(m, r.bindingId, r.actorId, 'failed', {
            requestId: id,
            attempts: r.attempts,
          });
        }
      });
      throw new ServiceUnavailableException('正文尚未确认入库，可稍后重试');
    } finally {
      if (fileId) await unlink(this.path(fileId)).catch(() => undefined);
      // This durable revoke path is independent of the snapshot queue.
      if (sessionId)
        await this.sessions
          .revokeOwnSession(claimed.bindingId, sessionId, claimed.actorId)
          .catch(() => undefined);
    }
  }
  async status(bindingId: string, actor: string, id: string) {
    await this.schema();
    await this.bindings.authorizeSnapshot(bindingId, actor);
    const row = await this.db.getRepository(DocumentSaveRequest).findOneBy({ id, bindingId });
    if (!row) throw new NotFoundException('保存请求不存在');
    return this.publicRequest(row);
  }
  async retry(bindingId: string, actor: string, id: string) {
    await this.schema();
    await this.bindings.authorizeSnapshot(bindingId, actor, true);
    const row = await this.db.transaction(async (m) => {
      await this.lockBinding(m, bindingId);
      const repo = m.getRepository(DocumentSaveRequest);
      const row = await repo.findOneBy({ id, bindingId, actorId: actor });
      if (!row) throw new NotFoundException('保存请求不存在');
      const state = await this.state(m, bindingId);
      if (row.seq !== state.requestedSeq || row.status !== 'FAILED')
        throw new ConflictException('请重新取得当前正文后创建新的保存请求');
      row.attempts = 0;
      row.leaseToken = null;
      row.status = 'PENDING';
      row.updatedAt = new Date();
      await repo.save(row);
      await this.audit(m, bindingId, actor, 'retried', { requestId: id });
      return row;
    });
    await this.schedule(row);
    return this.publicRequest(row);
  }
  async list(bindingId: string, actor: string) {
    await this.schema();
    await this.bindings.authorizeSnapshot(bindingId, actor);
    const state = await this.db.getRepository(DocumentSaveState).findOneBy({ bindingId });
    const rows = await this.db
      .getRepository(DocumentSnapshot)
      .find({ where: { bindingId }, order: { version: 'DESC' }, take: 100 });
    return {
      items: rows.map((r) => ({
        ...r,
        current: r.version === state?.currentVersion,
        kind: 'CRM_SNAPSHOT',
        vendorRevision: null,
      })),
      currentVersion: state?.currentVersion ?? 0,
      requestedSeq: state?.requestedSeq ?? 0,
      persistedSeq: state?.persistedSeq ?? 0,
      watermarkSource: 'CRM_REQUEST_SEQUENCE',
    };
  }
  private async read(bindingId: string, id: string) {
    const row = await this.db.getRepository(DocumentSnapshot).findOneBy({ id, bindingId });
    if (!row) throw new NotFoundException('正文版本不存在');
    let bytes: Buffer;
    try {
      bytes = await readFile(this.path(id));
    } catch {
      throw new ConflictException('历史正文文件缺失，无法读取或恢复');
    }
    if (bytes.length !== row.byteSize || sha256(bytes) !== row.sha256)
      throw new ConflictException('历史正文完整性校验失败');
    return { row, bytes, content: inspectSnapshot(bytes) };
  }
  async file(bindingId: string, id: string, actor: string) {
    await this.schema();
    const binding = await this.bindings.authorizeSnapshot(bindingId, actor);
    const snapshot = await this.read(bindingId, id);
    await this.db.transaction((m) =>
      this.audit(m, bindingId, actor, 'viewed', {
        version: snapshot.row.version,
        sha256: snapshot.row.sha256,
        representation: 'DOCX_PREVIEW',
      }),
    );
    const fileName = /\.docx$/i.test(binding.name) ? binding.name : binding.name + '.docx';
    return { row: snapshot.row, bytes: snapshot.bytes, fileName };
  }
  async detail(bindingId: string, id: string, actor: string) {
    await this.schema();
    await this.bindings.authorizeSnapshot(bindingId, actor);
    const r = await this.read(bindingId, id);
    await this.db.transaction((m) =>
      this.audit(m, bindingId, actor, 'viewed', { version: r.row.version }),
    );
    return { ...r.row, text: r.content.text, kind: 'CRM_SNAPSHOT', vendorRevision: null };
  }
  async diff(bindingId: string, from: string, to: string, actor: string) {
    await this.schema();
    await this.bindings.authorizeSnapshot(bindingId, actor);
    const [a, b] = await Promise.all([this.read(bindingId, from), this.read(bindingId, to)]);
    const changes = diffLines(a.content.text.split('\n'), b.content.text.split('\n'));
    await this.db.transaction((m) =>
      this.audit(m, bindingId, actor, 'compared', { from: a.row.version, to: b.row.version }),
    );
    return { from: a.row.version, to: b.row.version, changes, scope: 'TEXT_ONLY' };
  }
  async restore(
    bindingId: string,
    id: string,
    actor: string,
    name: string,
    expectedCurrentVersion: number,
  ) {
    await this.schema();
    await this.bindings.authorizeSnapshot(bindingId, actor, true);
    const target = await this.read(bindingId, id);
    const fileId = randomUUID();
    await mkdir(this.storage, { recursive: true });
    await writeFile(this.path(fileId), target.bytes, { flag: 'wx', mode: 0o600 });
    try {
      const row = await this.db.transaction(async (m) => {
        await this.lockBinding(m, bindingId);
        await this.bindings.authorizeSnapshot(bindingId, actor, true);
        const state = await this.state(m, bindingId);
        if (state.currentVersion !== expectedCurrentVersion)
          throw new ConflictException('当前版本已变化，请刷新后恢复');
        state.currentVersion++;
        state.requestedSeq++; // invalidate all pending exports
        const saved = await m.getRepository(DocumentSnapshot).save({
          id: fileId,
          bindingId,
          version: state.currentVersion,
          requestId: null,
          sha256: target.row.sha256,
          byteSize: target.bytes.length,
          source: 'CRM_RESTORE',
          restoredFrom: target.row.version,
          createdBy: actor,
          createdByName: name,
          createdAt: new Date(),
        });
        await m.getRepository(DocumentSaveState).save(state);
        await this.audit(m, bindingId, actor, 'restored', {
          version: saved.version,
          from: target.row.version,
          editorRestored: false,
        });
        return saved;
      });
      return {
        ...row,
        editorRestored: false,
        message: 'CRM 历史快照已恢复为新版本；在线编辑器正文未改变',
      };
    } catch (error) {
      await unlink(this.path(fileId)).catch(() => undefined);
      throw error;
    }
  }
  async comments(bindingId: string, actor: string, snapshotId: string) {
    await this.schema();
    await this.bindings.authorizeSnapshot(bindingId, actor);
    await this.read(bindingId, snapshotId);
    return {
      items: await this.db
        .getRepository(DocumentComment)
        .find({ where: { bindingId, snapshotId }, order: { createdAt: 'ASC' }, take: 200 }),
      source: 'CRM_BUSINESS_COMMENT',
    };
  }
  async comment(bindingId: string, actor: string, name: string, dto: SnapshotCommentDto) {
    await this.schema();
    const binding = await this.bindings.authorizeSnapshot(bindingId, actor, true);
    const snapshot = await this.read(bindingId, dto.snapshotId);
    if (snapshot.content.text.slice(dto.start, dto.start + dto.quote.length) !== dto.quote)
      throw new ConflictException('批注原文与该版本不一致，请重新定位');
    return this.db.transaction(async (m) => {
      await this.lockBinding(m, bindingId);
      await this.bindings.authorizeSnapshot(bindingId, actor, true);
      const repo = m.getRepository(DocumentComment);
      const parent = dto.parentId
        ? await repo.findOneBy({ id: dto.parentId, bindingId, snapshotId: dto.snapshotId })
        : null;
      if (dto.parentId && !parent) throw new NotFoundException('回复的批注不存在于当前版本');
      const row = await repo.save(
        repo.create({
          ...dto,
          parentId: parent?.id ?? null,
          id: randomUUID(),
          bindingId,
          createdBy: actor,
          createdByName: name,
          createdAt: new Date(),
        }),
      );
      const recipients = new Set(
        [parent?.createdBy, binding.createdBy].filter((r): r is string => !!r && r !== actor),
      );
      for (const recipientId of recipients) {
        try {
          await this.bindings.authorizeSnapshot(bindingId, recipientId);
        } catch {
          continue;
        }
        await notify(m, {
          recipientId,
          eventKey: 'crm-comment-' + row.id,
          kind: 'DOCUMENT_COMMENT',
          title: '业务文档有新的批注或回复',
          resourceCode: binding.businessType,
          resourceId: binding.businessId,
        });
      }
      await this.audit(m, bindingId, actor, 'commented', {
        commentId: row.id,
        snapshotId: dto.snapshotId,
        source: 'CRM_BUSINESS_COMMENT',
      });
      return row;
    });
  }
}
