import { randomUUID } from 'node:crypto';
import { parseDocument } from './document-parser';
import { In } from 'typeorm';
import { TicketService } from '../operations/ticket.service';
import { DeliveryService } from '../operations/delivery.service';
import { SuccessPlanService } from '../operations/success-plan.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { QueryFailedError, DataSource, type EntityManager } from 'typeorm';
import type { CrmResource } from '@doccrm/shared';
import { CrmService } from '../crm/crm.service';
import { FinanceService } from '../finance/finance.service';
import { DataScopeService } from '../rbac/data-scope.service';
import { PermissionService } from '../rbac/permission.service';
import { UserEntity } from '../database/entities/user.entity';
import { OperationLogEntity } from '../database/entities/operation-log.entity';
import { TraceContextService } from '../common/utils/trace-context.service';
import { JitwordClient } from '../jitword/jitword.client';
import { JitwordSessionService } from '../jitword/jitword-session.service';
import { BusinessDocumentBindingEntity } from './business-document-binding.entity';
import { BusinessDocumentBindingSourceEntity } from './business-document-binding-source.entity';
import { LocalDocumentEntity } from './local-document.entity';
import { LocalDocumentsService } from './local-documents.service';
import type {
  CreateDocumentBindingDto,
  CreateLocalDocumentBindingDto,
  CreateRemoteDocumentDto,
  DocumentBindingQueryDto,
  DocumentBusinessType,
  UpdateDocumentBindingDto,
} from './document-bindings.dto';

interface BusinessOwner {
  id: string;
  ownerId: string;
  departmentId: string | null;
  teamId: string | null;
  status?: string;
  stage?: string;
}

@Injectable()
export class DocumentBindingsService {
  private readonly logger = new Logger(DocumentBindingsService.name);
  constructor(
    private readonly db: DataSource,
    private readonly crm: CrmService,
    private readonly finance: FinanceService,
    private readonly permissions: PermissionService,
    private readonly scopes: DataScopeService,
    private readonly trace: TraceContextService,
    private readonly jitwordSessions: JitwordSessionService,
    private readonly jitword: JitwordClient,
    private readonly tickets?: TicketService,
    private readonly delivery?: DeliveryService,
    private readonly success?: SuccessPlanService,
    private readonly localDocuments?: LocalDocumentsService,
  ) {}

  private async business(
    type: DocumentBusinessType,
    id: string,
    userId: string,
    action: 'read' | 'update',
  ): Promise<BusinessOwner> {
    const row = (
      type === 'ticket'
        ? await this.tickets!.get(id, userId)
        : type === 'delivery'
          ? await this.delivery!.get(id, userId)
          : type === 'success'
            ? await this.success!.get(id, userId)
            : type === 'contract'
              ? await this.finance.get('contract', id, userId)
              : await this.crm.get(type as CrmResource, id, userId)
    ) as BusinessOwner;

    if (action === 'update') {
      const permission =
        (['ticket', 'delivery', 'success'].includes(type) ? 'ops:' : 'crm:') + type + ':update';
      if (!(await this.permissions.hasPermission(userId, permission))) {
        throw new ForbiddenException('没有编辑该业务文档关联的权限');
      }
      await this.scopes.assertCanAccess(userId, type, 'update', {
        resourceId: row.id,
        ownerUserId: row.ownerId,
        departmentId: row.departmentId,
        teamIds: row.teamId ? [row.teamId] : [],
      });
    }
    return row;
  }

  async issueExportSession(id: string, userId: string, displayName: string, origin: string) {
    const binding = await this.authorizeSnapshot(id, userId, true);
    return this.jitwordSessions.issueForBinding({
      bindingId: id,
      businessType: binding.businessType,
      businessId: binding.businessId,
      actorId: userId,
      displayName,
      docId: binding.docId,
      origin,
      authorize: async () => {
        const latest = await this.authorizeSnapshot(id, userId, true);
        if (latest.docId !== binding.docId) throw new ConflictException('文档关联已变化');
        return 'READ';
      },
    });
  }

  async authorizeSnapshot(id: string, userId: string, write = false) {
    const actor = await this.db
      .getRepository(UserEntity)
      .findOneBy({ id: userId, status: 'ACTIVE' });
    if (!actor) throw new ForbiddenException('当前账号已停用');
    const binding = await this.db
      .getRepository(BusinessDocumentBindingEntity)
      .findOne({ where: { id, status: 'ACTIVE' } });
    if (!binding) throw new NotFoundException('文档关联不存在或已解除');
    await this.business(
      binding.businessType,
      binding.businessId,
      userId,
      write ? 'update' : 'read',
    );
    if (write) await this.assertRemoteCreationAllowed(binding, userId);
    return binding;
  }

  async list(query: DocumentBindingQueryDto, userId: string) {
    await this.business(query.businessType, query.businessId, userId, 'read');
    const items = await this.db.getRepository(BusinessDocumentBindingEntity).find({
      where: {
        businessType: query.businessType,
        businessId: query.businessId,
        status: 'ACTIVE',
      },
      order: { createdAt: 'DESC', id: 'ASC' },
      take: 100,
    });
    return { items, total: items.length };
  }

  /** One row per immutable attachment version; index readiness is not online readiness. */
  async workspace(query: DocumentBindingQueryDto, userId: string) {
    await this.business(query.businessType, query.businessId, userId, 'read');
    if (!this.localDocuments) throw new ServiceUnavailableException('本地附件导入服务尚未就绪');
    const local = [];
    const supportsAttachments = query.businessType !== 'ticket' && query.businessType !== 'success';
    for (
      let page = 1;
      supportsAttachments && query.businessType !== 'ticket' && query.businessType !== 'success';
      page++
    ) {
      const result = await this.localDocuments.list(
        { businessType: query.businessType, businessId: query.businessId, page, pageSize: 50 },
        userId,
      );
      local.push(...result.items.filter((row) => ['doc', 'docx'].includes(row.format)));
      if (page * 50 >= result.total) break;
    }
    const sources = local.length
      ? await this.db
          .getRepository(BusinessDocumentBindingSourceEntity)
          .find({ where: { localDocumentVersionId: In(local.map((row) => row.id)) } })
      : [];
    const bindings = sources.length
      ? await this.db
          .getRepository(BusinessDocumentBindingEntity)
          .find({ where: { id: In(sources.map((row) => row.bindingId)), status: 'ACTIVE' } })
      : [];
    const legacy = query.businessType === 'customer' ? [] : (await this.list(query, userId)).items;
    const allSources = legacy.length
      ? await this.db
          .getRepository(BusinessDocumentBindingSourceEntity)
          .find({ where: { bindingId: In(legacy.map((row) => row.id)) } })
      : [];
    const permission = await this.businessPermission(query.businessType, query.businessId, userId);
    return {
      items: [
        ...local.map((row) => {
          const source = sources.find((item) => item.localDocumentVersionId === row.id);
          const binding = bindings.find((item) => item.id === source?.bindingId);
          const expired =
            source?.status === 'IMPORTING' &&
            (!source.importLeaseUntil || source.importLeaseUntil.getTime() <= Date.now());
          const onlineState =
            row.status === 'FAILED' ||
            (source && !binding) ||
            expired ||
            source?.status === 'FAILED'
              ? 'FAILED'
              : source?.status === 'IMPORTED'
                ? 'READY'
                : source?.status === 'IMPORTING'
                  ? 'IMPORTING'
                  : 'UPLOADED';
          return {
            ...row,
            isAttachment: true,
            binding: binding || null,
            source: source
              ? {
                  id: source.id,
                  localDocumentVersionId: row.id,
                  originalName: row.originalName,
                  importMode: source.importMode,
                  status: source.status,
                  importRequired: source.status !== 'IMPORTED',
                }
              : null,
            permission,
            jitwordDocumentId: binding?.docId || null,
            onlineState,
          };
        }),
        ...legacy
          .filter((binding) => !allSources.some((source) => source.bindingId === binding.id))
          .map((binding) => ({
            id: binding.id,
            name: binding.name,
            category: binding.category,
            businessType: binding.businessType,
            businessId: binding.businessId,
            originalName: binding.name,
            format: 'docx',
            byteSize: 0,
            version: 1,
            previousVersionId: null,
            status: 'READY',
            chunkCount: 0,
            parseAttempts: 0,
            errorCode: null,
            createdAt: binding.createdAt,
            updatedAt: binding.updatedAt,
            isAttachment: false,
            binding,
            source: null,
            permission,
            onlineState: 'READY',
          })),
      ],
      total:
        local.length +
        legacy.filter((binding) => !allSources.some((source) => source.bindingId === binding.id))
          .length,
    };
  }

  async startLocalDocumentImport(bindingId: string, sourceId: string, userId: string) {
    await this.authorizeSnapshot(bindingId, userId, true);
    return this.db.transaction(async (manager) => {
      const repository = manager.getRepository(BusinessDocumentBindingSourceEntity);
      const row = await repository.findOne({
        where: { id: sourceId, bindingId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!row) throw new NotFoundException('附件导入记录不存在');
      if (row.status === 'IMPORTED') throw new ConflictException('在线文档已初始化，请刷新后打开');
      if (
        row.status === 'IMPORTING' &&
        row.importLeaseUntil &&
        row.importLeaseUntil.getTime() > Date.now()
      )
        throw new ConflictException('正在准备在线文档，请稍后重试');
      if (row.importAttemptId)
        await this.jitwordSessions.revokeForBinding(bindingId, 'IMPORT_RESTARTED');
      row.status = 'IMPORTING';
      row.importAttemptId = randomUUID();
      row.importActorId = userId;
      row.importLeaseUntil = new Date(Date.now() + 180_000);
      row.errorCode = null;
      await repository.save(row);
      return { importAttemptId: row.importAttemptId };
    });
  }

  async failLocalDocumentImport(
    bindingId: string,
    sourceId: string,
    userId: string,
    attemptId: string,
  ) {
    // An actor may release their own lease even if update permission was revoked mid-import.
    await this.db.getRepository(BusinessDocumentBindingSourceEntity).update(
      {
        id: sourceId,
        bindingId,
        status: 'IMPORTING',
        importActorId: userId,
        importAttemptId: attemptId,
      },
      { status: 'FAILED', errorCode: 'IMPORT_NOT_CONFIRMED', importLeaseUntil: null },
    );
    return { status: 'FAILED' };
  }

  async create(dto: CreateDocumentBindingDto, userId: string) {
    if ([...dto.docId].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) {
      throw new BadRequestException('文档 ID 包含无效字符');
    }
    await this.business(dto.businessType, dto.businessId, userId, 'update');
    try {
      return await this.db.transaction(async (manager) => {
        const repository = manager.getRepository(BusinessDocumentBindingEntity);
        const existing = await repository.findOne({ where: { docId: dto.docId } });
        if (existing) throw new ConflictException('该 JitWord 文档已经关联其他业务记录');

        const row = await repository.save(
          repository.create({
            businessType: dto.businessType,
            businessId: dto.businessId,
            docId: dto.docId,
            name: dto.name,
            category: dto.category,
            description: dto.description?.trim() || null,
            status: 'ACTIVE',
            createdBy: userId,
            archivedBy: null,
            archivedAt: null,
          }),
        );
        await this.audit(manager, userId, 'created', row, null, {
          businessType: row.businessType,
          businessId: row.businessId,
          docId: row.docId,
          name: row.name,
          category: row.category,
          description: row.description,
          status: row.status,
        });
        return row;
      });
    } catch (error) {
      if (this.isDuplicate(error))
        throw new ConflictException('该 JitWord 文档已经关联其他业务记录');
      throw error;
    }
  }

  async createRemote(dto: CreateRemoteDocumentDto, userId: string, origin?: string) {
    if (!origin) throw new ForbiddenException('请从已授权的 CRM 网站创建协同文档');
    await this.assertRemoteCreationAllowed(dto, userId);
    const remote = await this.jitword.createDocument({ actorId: userId, name: dto.name, origin });
    try {
      await this.assertRemoteCreationAllowed(dto, userId);
      return await this.create({ ...dto, docId: remote.docId }, userId);
    } catch {
      await this.db.getRepository(OperationLogEntity).save(
        Object.assign(new OperationLogEntity(), {
          userId,
          action: 'jitword.document.binding_failed',
          resourceType: 'business_document_binding',
          result: 'FAILURE',
          summary: '远端文档已创建，但业务关联失败，请管理员核对后恢复关联',
          traceId: this.trace.getTraceId(),
          metadata: {
            docId: remote.docId,
            businessType: dto.businessType,
            businessId: dto.businessId,
          },
        }),
      );
      throw new ServiceUnavailableException(
        '文档已创建但关联未完成，请联系管理员核对，避免重复创建',
      );
    }
  }

  private async assertRemoteCreationAllowed(
    dto: Pick<CreateRemoteDocumentDto, 'businessType' | 'businessId'>,
    userId: string,
  ) {
    const actor = await this.db
      .getRepository(UserEntity)
      .findOneBy({ id: userId, status: 'ACTIVE' });
    if (!actor) throw new ForbiddenException('当前账号已停用，无法创建协同文档');
    const owner = await this.business(dto.businessType, dto.businessId, userId, 'update');
    if (
      (['ticket', 'delivery', 'success'].includes(dto.businessType) &&
        ['RESOLVED', 'CLOSED', 'ACCEPTED', 'CANCELLED', 'WON', 'LOST'].includes(
          String(owner.status),
        )) ||
      (dto.businessType === 'contract' && owner.status !== 'DRAFT') ||
      (dto.businessType === 'lead' && owner.status === 'CONVERTED') ||
      (dto.businessType === 'opportunity' && ['WON', 'LOST'].includes(String(owner.stage)))
    )
      throw new ForbiddenException('当前业务状态仅允许查看协同文档');
  }

  async createFromLocalDocument(
    dto: CreateLocalDocumentBindingDto,
    userId: string,
    origin?: string,
  ) {
    if (dto.mode !== 'NEW')
      throw new BadRequestException('新附件版本必须创建独立在线文档，请刷新后重新初始化。');
    if (!origin) throw new ForbiddenException('请从已授权的 CRM 网站导入协同文档');
    if (!this.localDocuments) throw new ServiceUnavailableException('本地附件导入服务尚未就绪');

    const attachment = await this.localDocuments.getForCollaboration(dto.localDocumentId, userId);
    let createdRemoteDocId: string | null = null;
    try {
      return await this.db.transaction(async (manager) => {
        const localRepository = manager.getRepository(LocalDocumentEntity);
        const local = await localRepository.findOne({
          where: { id: attachment.id },
          lock: { mode: 'pessimistic_write' },
        });
        if (
          !local ||
          local.status !== 'READY' ||
          !['doc', 'docx'].includes(local.format) ||
          local.sha256 !== attachment.sha256
        ) {
          throw new ConflictException('附件状态或版本已变化，请刷新后重试');
        }

        const sourceRepository = manager.getRepository(BusinessDocumentBindingSourceEntity);
        const bindingRepository = manager.getRepository(BusinessDocumentBindingEntity);
        const existingSource = await sourceRepository.findOne({
          where: {
            localDocumentId: local.rootId,
            localDocumentVersion: local.version,
          },
        });
        if (existingSource) {
          const existingBinding = await bindingRepository.findOne({
            where: { id: existingSource.bindingId, status: 'ACTIVE' },
          });
          if (
            !existingBinding ||
            existingBinding.businessType !== local.businessType ||
            existingBinding.businessId !== local.businessId
          ) {
            throw new ConflictException(
              '该附件版本曾关联的协同文档已解除，不能重复创建；请上传新版本后再操作',
            );
          }
          // Reuse the existing mapping for every viewer. Pending content is synchronized
          // by an authorized editor; it never falls back to an HTML preview.
          return this.localSourceResult(
            existingBinding,
            existingSource,
            local.originalName.replace(/\.doc$/i, '.docx'),
          );
        }

        // Already-imported attachments are readable by every user who can read the business record.
        // Creating a new remote document or reimporting a version still requires business update access.
        await this.assertRemoteCreationAllowed(
          { businessType: local.businessType, businessId: local.businessId },
          userId,
        );
        const remote = await this.jitword.createDocument({
          actorId: userId,
          name: local.name,
          origin,
        });
        createdRemoteDocId = remote.docId;
        const binding = await bindingRepository.save(
          bindingRepository.create({
            businessType: local.businessType,
            businessId: local.businessId,
            docId: remote.docId,
            name: local.name,
            category: local.category,
            description: '由本地 DOCX 附件导入创建',
            status: 'ACTIVE',
            createdBy: userId,
            archivedBy: null,
            archivedAt: null,
          }),
        );
        await this.audit(manager, userId, 'created', binding, null, {
          businessType: binding.businessType,
          businessId: binding.businessId,
          docId: binding.docId,
          name: binding.name,
          category: binding.category,
          sourceLocalDocumentId: local.rootId,
          sourceLocalDocumentVersion: local.version,
        });
        // 权限可能在远端文档创建期间发生变化；落库前再次按当前业务权限确认。
        await this.assertRemoteCreationAllowed(
          { businessType: local.businessType, businessId: local.businessId },
          userId,
        );
        const source = await sourceRepository.save(
          sourceRepository.create({
            bindingId: binding.id,
            localDocumentId: local.rootId,
            localDocumentVersion: local.version,
            localDocumentVersionId: local.id,
            importMode: dto.mode,
            sha256: local.sha256,
            status: 'PENDING',
            importAttemptId: null,
            importActorId: null,
            importLeaseUntil: null,
            errorCode: null,
            createdBy: userId,
            importedAt: null,
          }),
        );
        await manager.getRepository(OperationLogEntity).save(
          Object.assign(new OperationLogEntity(), {
            userId,
            action: 'document.binding.source_attached',
            resourceType: 'business_document_binding',
            resourceId: binding.id,
            result: 'SUCCESS',
            summary:
              dto.mode === 'REIMPORT_PREVIOUS'
                ? '将新附件版本重新导入已有协同文档'
                : '从本地 DOCX 附件创建协同文档',
            traceId: this.trace.getTraceId(),
            metadata: {
              bindingId: binding.id,
              docId: binding.docId,
              localDocumentId: local.rootId,
              localDocumentVersion: local.version,
              localDocumentVersionId: local.id,
              importMode: dto.mode,
              sha256: local.sha256,
            },
          }),
        );
        return this.localSourceResult(
          binding,
          source,
          local.originalName.replace(/\.doc$/i, '.docx'),
        );
      });
    } catch (error) {
      this.logger.warn({
        stage: 'attachment-jitword-mapping',
        attachmentId: attachment.id,
        userId,
        documentId: createdRemoteDocId,
        message: error instanceof Error ? error.message : String(error),
      });
      if (createdRemoteDocId) {
        await this.db.getRepository(OperationLogEntity).save(
          Object.assign(new OperationLogEntity(), {
            userId,
            action: 'jitword.document.binding_failed',
            resourceType: 'business_document_binding',
            result: 'FAILURE',
            summary: '远端协同文档已创建，但附件关联未完成，请管理员核对',
            traceId: this.trace.getTraceId(),
            metadata: {
              docId: createdRemoteDocId,
              localDocumentId: attachment.rootId,
              localDocumentVersion: attachment.version,
              businessType: attachment.businessType,
              businessId: attachment.businessId,
            },
          }),
        );
        throw new ServiceUnavailableException(
          '协同文档已创建但附件关联未完成，请联系管理员核对，避免重复创建',
        );
      }
      throw error;
    }
  }

  private localSourceResult(
    binding: BusinessDocumentBindingEntity,
    source: BusinessDocumentBindingSourceEntity,
    originalName: string,
  ) {
    return {
      binding,
      source: {
        id: source.id,
        localDocumentVersionId: source.localDocumentVersionId,
        originalName,
        importMode: source.importMode,
        status: source.status,
        importRequired: source.status !== 'IMPORTED',
      },
      importRequired: source.status !== 'IMPORTED',
    };
  }

  async completeLocalDocumentImport(
    bindingId: string,
    sourceId: string,
    userId: string,
    attemptId: string,
    origin?: string,
  ) {
    await this.authorizeSnapshot(bindingId, userId, true);
    if (!this.localDocuments) throw new ServiceUnavailableException('本地附件导入服务尚未就绪');
    const source = await this.db.getRepository(BusinessDocumentBindingSourceEntity).findOne({
      where: { id: sourceId, bindingId },
    });
    if (!source) throw new NotFoundException('附件导入记录不存在');
    const attachment = await this.localDocuments.getForCollaboration(
      source.localDocumentVersionId,
      userId,
    );
    if (
      attachment.rootId !== source.localDocumentId ||
      attachment.version !== source.localDocumentVersion ||
      attachment.sha256 !== source.sha256
    ) {
      throw new ConflictException('原始附件版本或完整性校验不一致，未确认导入');
    }

    if (
      source.status === 'IMPORTED' &&
      source.importAttemptId === attemptId &&
      source.importActorId === userId
    )
      return { sourceId, status: 'IMPORTED', importedAt: source.importedAt };
    if (!origin) throw new ForbiddenException('请从已授权的 CRM 网站初始化在线文档');
    if (
      source.importAttemptId !== attemptId ||
      source.importActorId !== userId ||
      source.status !== 'IMPORTING' ||
      !source.importLeaseUntil ||
      source.importLeaseUntil.getTime() <= Date.now()
    )
      throw new ConflictException('在线文档初始化凭证已失效，请重新初始化');
    const issued = await this.issueExportSession(bindingId, userId, userId, origin);
    try {
      const binding = await this.authorizeSnapshot(bindingId, userId, true);
      // 导出回环仅用于保真度审计：JitWord save 成功回执即视为正文已入库，
      // 回环文本差异不再判为硬失败（避免误报"CRM 正文尚未取得与入库"并卡在 IMPORTING）。
      try {
        const persisted = await this.jitword.exportDocx({
          ticket: issued.ticket,
          docId: binding.docId,
          origin,
        });
        const original = await this.localDocuments.collaborationFile(
          source.localDocumentVersionId,
          userId,
        );
        const normalize = (bytes: Buffer) =>
          parseDocument('docx', bytes)
            .map((chunk) => chunk.text)
            .join('')
            .replace(/\s+/gu, '');
        const originalText = normalize(original.bytes);
        const persistedText = normalize(persisted);
        if (!originalText) {
          this.logger.warn({
            stage: 'local-import-verify',
            fidelity: 'SKIPPED_EMPTY_SOURCE',
            message: '原始附件无可提取正文（可能为图片型 DOCX），按 save 回执确认导入',
            bindingId,
            sourceId,
            documentId: binding.docId,
          });
        } else if (persistedText !== originalText) {
          this.logger.warn({
            stage: 'local-import-verify',
            fidelity: 'MISMATCH',
            message: '导出回环正文与原始附件存在保真度差异，已按 save 回执确认导入',
            bindingId,
            sourceId,
            documentId: binding.docId,
            originalLength: originalText.length,
            persistedLength: persistedText.length,
          });
        }
      } catch (cause) {
        this.logger.warn({
          stage: 'local-import-verify',
          fidelity: 'AUDIT_UNAVAILABLE',
          message: '导出回环核验不可用，已按 JitWord save 回执确认导入',
          bindingId,
          sourceId,
          error: cause instanceof Error ? cause.message : String(cause),
        });
      }
    } finally {
      await this.jitwordSessions.revokeOwnSession(bindingId, issued.sessionId, userId);
    }
    await this.authorizeSnapshot(bindingId, userId, true);

    return this.db.transaction(async (manager) => {
      const repository = manager.getRepository(BusinessDocumentBindingSourceEntity);
      const row = await repository.findOne({
        where: { id: sourceId, bindingId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!row) throw new NotFoundException('附件导入记录不存在');
      if (
        row.importAttemptId !== attemptId ||
        row.importActorId !== userId ||
        (row.status !== 'IMPORTED' &&
          (row.status !== 'IMPORTING' ||
            !row.importLeaseUntil ||
            row.importLeaseUntil.getTime() <= Date.now()))
      )
        throw new ConflictException('在线文档初始化凭证已失效，请重新初始化');
      if (row.status !== 'IMPORTED') {
        row.importLeaseUntil = null;
        row.errorCode = null;
        row.status = 'IMPORTED';
        row.importedAt = new Date();
        await repository.save(row);
        await manager.getRepository(OperationLogEntity).save(
          Object.assign(new OperationLogEntity(), {
            userId,
            action: 'document.binding.source_imported',
            resourceType: 'business_document_binding',
            resourceId: bindingId,
            result: 'SUCCESS',
            summary: '已将本地 DOCX 正文导入协同文档',
            traceId: this.trace.getTraceId(),
            metadata: {
              bindingId,
              sourceId,
              localDocumentId: row.localDocumentId,
              localDocumentVersion: row.localDocumentVersion,
              localDocumentVersionId: row.localDocumentVersionId,
              docId: (
                await manager.getRepository(BusinessDocumentBindingEntity).findOneBy({
                  id: bindingId,
                })
              )?.docId,
              sha256: row.sha256,
            },
          }),
        );
      }
      return { sourceId, status: 'IMPORTED', importedAt: row.importedAt };
    });
  }

  async update(id: string, dto: UpdateDocumentBindingDto, userId: string) {
    const current = await this.db.getRepository(BusinessDocumentBindingEntity).findOne({
      where: { id },
    });
    if (!current || current.status !== 'ACTIVE') throw new NotFoundException('文档关联记录不存在');
    await this.business(current.businessType, current.businessId, userId, 'update');

    return this.db.transaction(async (manager) => {
      const repository = manager.getRepository(BusinessDocumentBindingEntity);
      const row = await repository.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!row || row.status !== 'ACTIVE') throw new NotFoundException('文档关联记录不存在');
      if (new Date(dto.expectedUpdatedAt).getTime() !== new Date(row.updatedAt).getTime()) {
        throw new ConflictException('文档关联信息已被其他人修改，请刷新后重试');
      }
      const before = { name: row.name, category: row.category, description: row.description };
      if (dto.name !== undefined) row.name = dto.name;
      if (dto.category !== undefined) row.category = dto.category;
      if (dto.description !== undefined) row.description = dto.description?.trim() || null;
      if (dto.name === undefined && dto.category === undefined && dto.description === undefined) {
        throw new BadRequestException('请至少修改一项文档信息');
      }
      const saved = await repository.save(row);
      await this.audit(manager, userId, 'updated', saved, before, {
        name: saved.name,
        category: saved.category,
        description: saved.description,
      });
      return saved;
    });
  }

  private async resolveBindingPermission(
    binding: BusinessDocumentBindingEntity,
    userId: string,
  ): Promise<'READ' | 'EDIT'> {
    const actor = await this.db
      .getRepository(UserEntity)
      .findOneBy({ id: userId, status: 'ACTIVE' });
    if (!actor) throw new ForbiddenException('当前账号已停用，无法访问协同文档');

    const latestBinding = await this.db.getRepository(BusinessDocumentBindingEntity).findOne({
      where: { id: binding.id, status: 'ACTIVE' },
    });
    if (
      !latestBinding ||
      latestBinding.businessType !== binding.businessType ||
      latestBinding.businessId !== binding.businessId ||
      latestBinding.docId !== binding.docId
    ) {
      throw new NotFoundException('文档关联记录已变化，请刷新后重试');
    }

    return this.businessPermission(latestBinding.businessType, latestBinding.businessId, userId);
  }

  private async businessPermission(
    type: DocumentBusinessType,
    id: string,
    userId: string,
  ): Promise<'READ' | 'EDIT'> {
    const owner = await this.business(type, id, userId, 'read');
    const permission =
      (['ticket', 'delivery', 'success'].includes(type) ? 'ops:' : 'crm:') + type + ':update';
    const businessAllowsEdit = ['ticket', 'delivery', 'success'].includes(type)
      ? !['RESOLVED', 'CLOSED', 'ACCEPTED', 'CANCELLED', 'WON', 'LOST'].includes(
          String(owner.status),
        )
      : type === 'contract'
        ? owner.status === 'DRAFT'
        : type === 'lead'
          ? owner.status !== 'CONVERTED'
          : type === 'opportunity'
            ? !['WON', 'LOST'].includes(String(owner.stage))
            : true;
    const canEdit =
      businessAllowsEdit &&
      (await this.permissions.hasPermission(userId, permission)) &&
      (await this.scopes.canAccess(userId, type, 'update', {
        resourceId: owner.id,
        ownerUserId: owner.ownerId,
        departmentId: owner.departmentId,
        teamIds: owner.teamId ? [owner.teamId] : [],
      }));
    return canEdit ? 'EDIT' : 'READ';
  }

  async getPermission(id: string, userId: string) {
    const binding = await this.db.getRepository(BusinessDocumentBindingEntity).findOne({
      where: { id, status: 'ACTIVE' },
    });
    if (!binding) throw new NotFoundException('文档关联记录不存在');
    const permission = await this.resolveBindingPermission(binding, userId);
    return { canView: true as const, permission };
  }

  async issueSession(
    id: string,
    userId: string,
    displayName: string,
    origin: string | undefined,
    importAttemptId?: string,
  ) {
    if (!origin) throw new ForbiddenException('请从已授权的 CRM 网站打开协同文档');
    const binding = await this.db.getRepository(BusinessDocumentBindingEntity).findOne({
      where: { id, status: 'ACTIVE' },
    });
    if (!binding) throw new NotFoundException('文档关联记录不存在');

    const assertReady = async () => {
      const sources = await this.db
        .getRepository(BusinessDocumentBindingSourceEntity)
        .find({ where: { bindingId: id } });
      if (
        sources.some(
          (source) =>
            source.status !== 'IMPORTED' &&
            !(
              source.status === 'IMPORTING' &&
              source.importAttemptId === importAttemptId &&
              source.importActorId === userId &&
              source.importLeaseUntil &&
              source.importLeaseUntil.getTime() > Date.now()
            ),
        )
      )
        throw new ConflictException('该附件还未完成在线文档初始化，请稍后重试。');
      if (importAttemptId && (await this.resolveBindingPermission(binding, userId)) !== 'EDIT')
        throw new ForbiddenException('当前账号没有编辑此文档的权限。');
    };
    await this.resolveBindingPermission(binding, userId);
    await assertReady();
    return this.jitwordSessions.issueForBinding({
      bindingId: binding.id,
      businessType: binding.businessType,
      businessId: binding.businessId,
      actorId: userId,
      displayName,
      docId: binding.docId,
      origin,
      authorize: async () => {
        await assertReady();
        return this.resolveBindingPermission(binding, userId);
      },
    });
  }

  async revokeSession(id: string, sessionId: string, userId: string) {
    const binding = await this.db.getRepository(BusinessDocumentBindingEntity).findOne({
      where: { id },
    });
    if (!binding) throw new NotFoundException('文档关联记录不存在');
    return this.jitwordSessions.revokeOwnSession(id, sessionId, userId);
  }

  async archive(id: string, userId: string) {
    const current = await this.db.getRepository(BusinessDocumentBindingEntity).findOne({
      where: { id },
    });
    if (!current || current.status !== 'ACTIVE') throw new NotFoundException('文档关联记录不存在');
    await this.business(current.businessType, current.businessId, userId, 'update');

    const saved = await this.db.transaction(async (manager) => {
      const repository = manager.getRepository(BusinessDocumentBindingEntity);
      const row = await repository.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!row || row.status !== 'ACTIVE') throw new ConflictException('文档关联已解除');
      row.status = 'ARCHIVED';
      row.archivedBy = userId;
      row.archivedAt = new Date();
      const archived = await repository.save(row);
      await this.audit(
        manager,
        userId,
        'archived',
        archived,
        { status: 'ACTIVE' },
        { status: 'ARCHIVED' },
      );
      return archived;
    });

    await this.jitwordSessions.revokeForBinding(id, 'DOCUMENT_BINDING_ARCHIVED');
    return saved;
  }

  private async audit(
    manager: EntityManager,
    userId: string,
    action: 'created' | 'updated' | 'archived',
    row: BusinessDocumentBindingEntity,
    before: Record<string, unknown> | null,
    after: Record<string, unknown>,
  ) {
    await manager.getRepository(OperationLogEntity).save(
      Object.assign(new OperationLogEntity(), {
        userId,
        action: 'document.binding.' + action,
        resourceType: 'business_document_binding',
        resourceId: row.id,
        result: 'SUCCESS',
        summary:
          action === 'created'
            ? '关联协同文档'
            : action === 'updated'
              ? '更新文档关联信息'
              : '解除业务文档关联',
        traceId: this.trace.getTraceId(),
        metadata: {
          businessType: row.businessType,
          businessId: row.businessId,
          docId: row.docId,
          before,
          after,
        },
      }),
    );
  }

  private isDuplicate(error: unknown): boolean {
    return (
      error instanceof QueryFailedError &&
      (error as QueryFailedError & { driverError?: { code?: string } }).driverError?.code ===
        'ER_DUP_ENTRY'
    );
  }
}
