import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { convertDocToDocx } from './doc-convert';
import { InjectQueue } from '@nestjs/bull';
import { ConfigService } from '@nestjs/config';
import type { Queue } from 'bull';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { TextDecoder } from 'node:util';
import { Brackets, DataSource, type EntityManager } from 'typeorm';
import { CrmService } from '../crm/crm.service';
import { FinanceService } from '../finance/finance.service';
import { OperationLogEntity } from '../database/entities/operation-log.entity';
import { PermissionService } from '../rbac/permission.service';
import { DataScopeService } from '../rbac/data-scope.service';
import { TraceContextService } from '../common/utils/trace-context.service';
import { DocumentChunkEntity, LocalDocumentEntity } from './local-document.entity';
import { BusinessDocumentBindingSourceEntity } from './business-document-binding-source.entity';
import {
  LOCAL_DOCUMENT_BUSINESS_TYPES as DOCUMENT_BUSINESS_TYPES,
  type LocalDocumentBusinessType as DocumentBusinessType,
} from './local-document.types';
import { DeliveryService } from '../operations/delivery.service';
import { DocumentParseError, documentFormat, parseDocument } from './document-parser';
import type {
  LocalDocumentQueryDto,
  UpdateLocalDocumentDto,
  UploadLocalDocumentDto,
} from './local-document.dto';

export const DOCUMENT_QUEUE = 'document-index';
export interface UploadedDocument {
  originalname: string;
  buffer: Buffer;
}

@Injectable()
export class LocalDocumentsService {
  private readonly storage: string;
  constructor(
    private readonly db: DataSource,
    private readonly crm: CrmService,
    private readonly finance: FinanceService,
    private readonly delivery: DeliveryService,
    private readonly permissions: PermissionService,
    private readonly scopes: DataScopeService,
    private readonly trace: TraceContextService,
    config: ConfigService,
    @InjectQueue(DOCUMENT_QUEUE) private readonly queue: Queue,
  ) {
    this.storage = resolve(
      config.get<string>('DOCUMENT_STORAGE_DIR') || resolve(__dirname, '../../../../var/documents'),
    );
  }

  private filePath(id: string) {
    if (!/^[a-f0-9-]{36}$/i.test(id)) throw new BadRequestException('文档标识无效');
    return resolve(this.storage, id + '.bin');
  }

  private async business(type: DocumentBusinessType, id: string, user: string, write = false) {
    const row =
      type === 'delivery'
        ? await this.delivery.get(id, user)
        : type === 'contract'
          ? await this.finance.get('contract', id, user)
          : await this.crm.get(type, id, user);
    if (write) {
      if (
        !(await this.permissions.hasPermission(
          user,
          type === 'delivery' ? 'ops:delivery:update' : `crm:${type}:update`,
        ))
      )
        throw new ForbiddenException('没有维护此业务文档的权限');
      await this.scopes.assertCanAccess(user, type, 'update', {
        resourceId: row.id,
        ownerUserId: row.ownerId,
        departmentId: row.departmentId,
        teamIds: row.teamId ? [String(row.teamId)] : [],
      });
    }
    return row;
  }

  private async requireSchema() {
    const runner = this.db.createQueryRunner();
    try {
      if (!(await runner.hasTable('local_document')))
        throw new ServiceUnavailableException('本地文档功能需先完成数据库迁移');
    } finally {
      await runner.release();
    }
  }

  private async accessible(user: string) {
    await this.requireSchema();
    const branches: { sql: string; params: Record<string, unknown> }[] = [];
    for (const type of DOCUMENT_BUSINESS_TYPES) {
      if (
        (type === 'contract' || type === 'delivery') &&
        !(await this.permissions.hasPermission(user, 'crm:customer:read'))
      )
        continue;
      if (type === 'delivery' && !(await this.permissions.hasPermission(user, 'crm:contract:read')))
        continue;
      if (
        !(await this.permissions.hasPermission(
          user,
          type === 'delivery' ? 'ops:delivery:read' : `crm:${type}:read`,
        )) ||
        !(await this.scopes.getEffectiveScope(user, type, 'read'))
      )
        continue;
      const parent =
        type === 'delivery'
          ? await this.delivery.query(user)
          : type === 'contract'
            ? await this.finance.query(type, user)
            : await this.crm.query(type, user);
      let sql = parent.select(parent.alias + '.id').getQuery();
      const params: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(parent.getParameters()).sort(
        (a, b) => b[0].length - a[0].length,
      )) {
        sql = sql
          .replaceAll(':...' + key, ':...doc_' + type + '_' + key)
          .replace(new RegExp(':' + key + '\\b', 'g'), ':doc_' + type + '_' + key);
        params['doc_' + type + '_' + key] = value;
      }
      params['doc_type_' + type] = type;
      branches.push({
        sql: `(document.businessType = :doc_type_${type} AND document.businessId IN (${sql}))`,
        params,
      });
    }
    const query = this.db
      .getRepository(LocalDocumentEntity)
      .createQueryBuilder('document')
      .where('document.status != :deleted', { deleted: 'DELETED' });
    if (!branches.length) query.andWhere('1=0');
    else
      query.andWhere(
        new Brackets((q) => {
          for (const branch of branches) q.orWhere(branch.sql, branch.params);
        }),
      );
    return query;
  }

  private filter(
    query: Awaited<ReturnType<LocalDocumentsService['accessible']>>,
    filter: LocalDocumentQueryDto,
  ) {
    for (const key of ['businessType', 'businessId', 'category', 'status'] as const)
      if (filter[key])
        query.andWhere(`document.${key} = :doc_filter_${key}`, {
          ['doc_filter_' + key]: filter[key],
        });
    if (filter.documentId)
      query.andWhere('document.id = :doc_filter_id', { doc_filter_id: filter.documentId });
    return query;
  }

  async list(filter: LocalDocumentQueryDto, user: string) {
    const query = this.filter(await this.accessible(user), filter);
    if (filter.q?.trim())
      query.andWhere('document.name LIKE :doc_name', { doc_name: '%' + filter.q.trim() + '%' });
    const [items, total] = await query
      .orderBy('document.createdAt', 'DESC')
      .addOrderBy('document.id', 'ASC')
      .skip((filter.page - 1) * filter.pageSize)
      .take(filter.pageSize)
      .getManyAndCount();
    return { items, total, page: filter.page, pageSize: filter.pageSize };
  }

  async get(id: string, user: string) {
    const row = await (
      await this.accessible(user)
    )
      .andWhere('document.id = :documentId', { documentId: id })
      .getOne();
    if (!row) throw new NotFoundException('文档不存在或无权查看');
    return row;
  }

  /** Authorize an attachment as a source for JitWord import; never trusts a client-supplied path. */
  async getForCollaboration(id: string, user: string) {
    const row = await this.get(id, user);
    await this.business(row.businessType, row.businessId, user, false);
    if (!['doc', 'docx'].includes(row.format))
      throw new BadRequestException('只有 DOC/DOCX 附件可以协同编辑');
    if (row.status !== 'READY')
      throw new ConflictException('附件尚未处理完成，请等待状态变为可检索后再导入');
    await this.download(id, user);
    return row;
  }

  async collaborationFile(id: string, user: string) {
    const row = await this.getForCollaboration(id, user);
    const { bytes } = await this.download(id, user);
    return { bytes: row.format === 'doc' ? await convertDocToDocx(bytes) : bytes };
  }

  async upload(dto: UploadLocalDocumentDto, file: UploadedDocument | undefined, user: string) {
    await this.requireSchema();
    await this.business(dto.businessType, dto.businessId, user, true);
    if (!file) throw new BadRequestException('请选择待上传的文档');
    let format: 'txt' | 'doc' | 'docx' | 'xlsx';
    try {
      format = documentFormat(file.originalname, file.buffer);
    } catch {
      throw new BadRequestException(
        '文件格式或内容不受支持，请上传 10 MB 以内的 UTF-8 TXT、DOC、DOCX 或 XLSX',
      );
    }
    let uploadName = file.originalname;
    if ([...uploadName].every((char) => char.charCodeAt(0) <= 255)) {
      try {
        uploadName = new TextDecoder('utf-8', { fatal: true }).decode(
          Buffer.from(uploadName, 'latin1'),
        );
      } catch {
        /* Preserve a correctly decoded legacy filename. */
      }
    }
    const originalName = [...uploadName]
      .map((char) =>
        char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127 || '/\\'.includes(char) ? '_' : char,
      )
      .slice(0, 191)
      .join('');
    const id = randomUUID();
    await mkdir(this.storage, { recursive: true });
    await writeFile(this.filePath(id), file.buffer, { flag: 'wx', mode: 0o600 });
    let row: LocalDocumentEntity;
    try {
      row = await this.db.transaction(async (manager) => {
        const repository = manager.getRepository(LocalDocumentEntity);
        let version = 1;
        let rootId: string = id;
        if (dto.previousVersionId) {
          const previous = await repository.findOne({
            where: { id: dto.previousVersionId },
            lock: { mode: 'pessimistic_write' },
          });
          if (
            !previous ||
            previous.status === 'DELETED' ||
            previous.businessType !== dto.businessType ||
            previous.businessId !== dto.businessId
          )
            throw new BadRequestException('上一版本不属于当前业务记录');
          if (await repository.existsBy({ previousVersionId: previous.id }))
            throw new ConflictException('该版本已有后续版本，请刷新后上传');
          version = previous.version + 1;
          rootId = previous.rootId;
        }
        const saved = await repository.save(
          repository.create({
            id,
            rootId,
            businessType: dto.businessType,
            businessId: dto.businessId,
            name: dto.name,
            category: dto.category,
            originalName,
            format,
            byteSize: file.buffer.length,
            sha256: createHash('sha256').update(file.buffer).digest('hex'),
            previousVersionId: dto.previousVersionId || null,
            version,
            status: 'PENDING',
            generation: 1,
            parseAttempts: 0,
            errorCode: null,
            chunkCount: 0,
            fileRemoved: false,
            createdBy: user,
          }),
        );
        await this.audit(manager, saved, user, 'uploaded');
        return saved;
      });
    } catch (error) {
      await rm(this.filePath(id), { force: true });
      throw error;
    }
    await this.schedule(row);
    return row;
  }

  private async schedule(row: LocalDocumentEntity) {
    try {
      await this.queue.add(
        row.status === 'DELETED' ? 'cleanup' : 'parse',
        { id: row.id, generation: row.generation },
        {
          jobId: row.id + '-' + row.generation + (row.status === 'DELETED' ? '-cleanup' : ''),
          attempts: 3,
          backoff: { type: 'exponential', delay: 2000 },
          removeOnComplete: true,
          removeOnFail: 100,
        },
      );
    } catch {
      /* MySQL pending/deleted state is durable; recovery re-enqueues after Redis recovers. */
    }
  }

  async retry(id: string, user: string) {
    const current = await this.get(id, user);
    await this.business(current.businessType, current.businessId, user, true);
    const row = await this.db.transaction(async (manager) => {
      const repository = manager.getRepository(LocalDocumentEntity);
      const document = await repository.findOneOrFail({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!['READY', 'FAILED'].includes(document.status))
        throw new ConflictException('文档正在处理或已删除，请刷新后重试');
      document.status = 'PENDING';
      document.generation++;
      document.errorCode = null;
      const saved = await repository.save(document);
      await this.audit(manager, saved, user, 'reindex_requested');
      return saved;
    });
    await this.schedule(row);
    return row;
  }

  async update(id: string, dto: UpdateLocalDocumentDto, user: string) {
    const current = await this.get(id, user);
    await this.business(current.businessType, current.businessId, user, true);
    if (dto.name === undefined && dto.category === undefined)
      throw new BadRequestException('请至少修改一项文档信息');
    return this.db.transaction(async (manager) => {
      const repository = manager.getRepository(LocalDocumentEntity);
      const document = await repository.findOneOrFail({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (
        document.status === 'DELETED' ||
        new Date(dto.expectedUpdatedAt).getTime() !== document.updatedAt.getTime()
      )
        throw new ConflictException('文档信息已变化，请刷新后重试');
      if (dto.name !== undefined) document.name = dto.name;
      if (dto.category !== undefined) document.category = dto.category;
      const saved = await repository.save(document);
      await this.audit(manager, saved, user, 'metadata_updated');
      return saved;
    });
  }

  async remove(id: string, user: string) {
    const current = await this.get(id, user);
    await this.business(current.businessType, current.businessId, user, true);
    if (
      await this.db
        .getRepository(BusinessDocumentBindingSourceEntity)
        .existsBy({ localDocumentVersionId: id })
    ) {
      throw new ConflictException('该附件版本已作为协同文档来源，受原件保护，不能删除');
    }
    const row = await this.db.transaction(async (manager) => {
      const repository = manager.getRepository(LocalDocumentEntity);
      const document = await repository.findOneOrFail({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      document.status = 'DELETED';
      document.generation++;
      document.chunkCount = 0;
      await manager.getRepository(DocumentChunkEntity).delete({ documentId: id });
      const saved = await repository.save(document);
      await this.audit(manager, saved, user, 'deleted');
      return saved;
    });
    await this.schedule(row);
    return { id: row.id, status: row.status };
  }

  async cleanup(id: string) {
    const repository = this.db.getRepository(LocalDocumentEntity);
    const row = await repository.findOneBy({ id, status: 'DELETED', fileRemoved: false });
    if (!row) return;
    await rm(this.filePath(id), { force: true });
    await repository.update({ id, status: 'DELETED' }, { fileRemoved: true });
  }

  async recover() {
    const runner = this.db.createQueryRunner();
    try {
      if (!(await runner.hasTable('local_document'))) return;
    } finally {
      await runner.release();
    }
    let cursor = '';
    while (true) {
      const rows = await this.db
        .getRepository(LocalDocumentEntity)
        .createQueryBuilder('d')
        .where("(d.status IN ('PENDING','PROCESSING') OR (d.status='DELETED' AND d.fileRemoved=0))")
        .andWhere('d.id > :cursor', { cursor })
        .orderBy('d.id', 'ASC')
        .take(100)
        .getMany();
      for (const row of rows) await this.schedule(row);
      if (rows.length < 100) return;
      cursor = rows[rows.length - 1].id;
    }
  }

  async process(id: string, generation: number) {
    const row = await this.db.transaction(async (manager) => {
      const repository = manager.getRepository(LocalDocumentEntity);
      const document = await repository.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (
        !document ||
        document.generation !== generation ||
        ['READY', 'DELETED'].includes(document.status)
      )
        return null;
      document.status = 'PROCESSING';
      document.parseAttempts++;
      document.errorCode = null;
      return repository.save(document);
    });
    if (!row) return;
    try {
      let bytes: Buffer;
      try {
        bytes = await readFile(this.filePath(id));
      } catch {
        // 下载/读取阶段失败与完整性、解析阶段区分记录，便于定位卡住的真实环节。
        throw new DocumentParseError('FILE_UNAVAILABLE');
      }
      if (createHash('sha256').update(bytes).digest('hex') !== row.sha256)
        throw new DocumentParseError('INTEGRITY_MISMATCH');
      const chunks =
        row.format === 'doc'
          ? parseDocument('docx', await convertDocToDocx(bytes))
          : parseDocument(row.format, bytes);
      await this.db.transaction(async (manager) => {
        const repository = manager.getRepository(LocalDocumentEntity);
        const latest = await repository.findOneOrFail({
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        if (latest.generation !== generation || latest.status === 'DELETED') return;
        await manager.getRepository(DocumentChunkEntity).delete({ documentId: id });
        for (let start = 0; start < chunks.length; start += 100) {
          await manager
            .getRepository(DocumentChunkEntity)
            .insert(
              chunks
                .slice(start, start + 100)
                .map((chunk) => ({ ...chunk, id: randomUUID(), documentId: id })),
            );
        }
        latest.status = 'READY';
        latest.chunkCount = chunks.length;
        latest.errorCode = null;
        await repository.save(latest);
      });
    } catch (error) {
      const code = error instanceof DocumentParseError ? error.code : 'PROCESSING_FAILED';
      await this.db
        .getRepository(LocalDocumentEntity)
        .createQueryBuilder()
        .update()
        .set({ status: 'FAILED', errorCode: code })
        .where('id = :id AND generation = :generation AND status != :deleted', {
          id,
          generation,
          deleted: 'DELETED',
        })
        .execute();
      // Safe code only: file contents, paths and parser exceptions never reach Bull job metadata.
      throw new Error(code);
    }
  }

  async chunks(id: string, filter: LocalDocumentQueryDto, user: string) {
    const document = await this.get(id, user);
    if (document.status !== 'READY') throw new ConflictException('文档尚未解析成功');
    const [items, total] = await this.db.getRepository(DocumentChunkEntity).findAndCount({
      where: { documentId: id },
      order: { ordinal: 'ASC' },
      take: filter.pageSize,
      skip: (filter.page - 1) * filter.pageSize,
    });
    return { document, items, total, page: filter.page, pageSize: filter.pageSize };
  }

  async download(id: string, user: string) {
    const document = await this.get(id, user);
    let bytes: Buffer;
    try {
      bytes = await readFile(this.filePath(id));
    } catch {
      throw new NotFoundException('原始文件不可用，请联系文档负责人');
    }
    if (createHash('sha256').update(bytes).digest('hex') !== document.sha256)
      throw new ConflictException('原始文件完整性校验失败，请联系文档负责人');
    return { document, bytes };
  }

  async search(filter: LocalDocumentQueryDto, user: string) {
    const started = performance.now();
    const keywords = filter.q?.trim();
    if (!keywords || keywords.length < 2)
      throw new BadRequestException('请输入至少两个字符的检索关键词');
    const query = this.filter(await this.accessible(user), filter)
      .innerJoin(DocumentChunkEntity, 'chunk', 'chunk.documentId = document.id')
      .andWhere('document.status = :ready', { ready: 'READY' });
    if (!filter.documentId)
      query.andWhere(
        "NOT EXISTS (SELECT 1 FROM local_document newer WHERE newer.root_id = document.root_id AND newer.version > document.version AND newer.status = 'READY')",
      );
    // Natural-language mode treats input as data; users cannot inject Boolean operators or SQL.
    const match = 'MATCH(chunk.text) AGAINST (:keywords IN NATURAL LANGUAGE MODE)';
    query.andWhere(match + ' > 0', { keywords });
    const count = await query.clone().select('COUNT(*)', 'total').getRawOne<{ total: string }>();
    const items = await query
      .select('chunk.id', 'chunkId')
      .addSelect('document.id', 'documentId')
      .addSelect('document.name', 'name')
      .addSelect('document.version', 'version')
      .addSelect('document.category', 'category')
      .addSelect('document.businessType', 'businessType')
      .addSelect('document.businessId', 'businessId')
      .addSelect('chunk.ordinal', 'ordinal')
      .addSelect('chunk.locator', 'locator')
      .addSelect('chunk.text', 'text')
      .addSelect(match, 'score')
      .orderBy('score', 'DESC')
      .addOrderBy('chunk.id', 'ASC')
      .offset((filter.page - 1) * filter.pageSize)
      .limit(filter.pageSize)
      .getRawMany();
    return {
      items,
      total: Number(count?.total || 0),
      page: filter.page,
      pageSize: filter.pageSize,
      elapsedMs: Math.round(performance.now() - started),
    };
  }

  private async audit(
    manager: EntityManager,
    row: LocalDocumentEntity,
    userId: string,
    action: string,
  ) {
    await manager.getRepository(OperationLogEntity).save(
      Object.assign(new OperationLogEntity(), {
        userId,
        action: 'document.local.' + action,
        resourceType: 'local_document',
        resourceId: row.id,
        result: 'SUCCESS',
        summary: '本地文档操作',
        traceId: this.trace.getTraceId(),
        metadata: {
          businessType: row.businessType,
          businessId: row.businessId,
          version: row.version,
          format: row.format,
        },
      }),
    );
  }
}
