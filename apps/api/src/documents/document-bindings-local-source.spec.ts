import type { DataSource } from 'typeorm';
import { ForbiddenException } from '@nestjs/common';
import { DocumentBindingsService } from './document-bindings.service';
import { BusinessDocumentBindingEntity } from './business-document-binding.entity';
import { BusinessDocumentBindingSourceEntity } from './business-document-binding-source.entity';
import { LocalDocumentEntity } from './local-document.entity';
import { UserEntity } from '../database/entities/user.entity';
import type { CrmService } from '../crm/crm.service';
import type { FinanceService } from '../finance/finance.service';
import type { PermissionService } from '../rbac/permission.service';
import type { DataScopeService } from '../rbac/data-scope.service';
import type { TraceContextService } from '../common/utils/trace-context.service';
import type { JitwordSessionService } from '../jitword/jitword-session.service';
import type { JitwordClient } from '../jitword/jitword.client';
import type { LocalDocumentsService } from './local-documents.service';

const userId = 'current-user';
const owner = {
  id: 'customer-1',
  ownerId: 'owner-1',
  departmentId: null,
  teamId: null,
  status: 'ACTIVE',
};
const binding = {
  id: 'binding-1',
  businessType: 'customer',
  businessId: 'customer-1',
  docId: 'jitword-doc-1',
  name: '客户访谈纪要',
  category: 'CUSTOMER_INTERVIEW',
  description: null,
  status: 'ACTIVE',
};
const previous = {
  id: 'local-v1',
  rootId: 'local-root',
  businessType: 'customer',
  businessId: 'customer-1',
  name: '客户访谈纪要',
  category: 'CUSTOMER_INTERVIEW',
  originalName: 'interview-v1.docx',
  format: 'docx',
  version: 1,
  previousVersionId: null,
  status: 'READY',
  sha256: 'a'.repeat(64),
};
const current = {
  ...previous,
  id: 'local-v2',
  originalName: 'interview-v2.docx',
  version: 2,
  previousVersionId: 'local-v1',
  sha256: 'b'.repeat(64),
};

function setup(
  options: {
    local?: typeof current;
    previousSource?: Record<string, unknown> | null;
    currentSource?: Record<string, unknown> | null;
    existingBinding?: Record<string, unknown> | null;
    canUpdate?: boolean;
  } = {},
) {
  const local = options.local || previous;
  const localRepository = {
    findOne: jest.fn(async ({ where }: { where: { id: string } }) =>
      where.id === local.id ? local : where.id === previous.id ? previous : null,
    ),
  };
  const sourceRepository = {
    findOne: jest.fn(async ({ where }: { where: Record<string, unknown> }) =>
      'localDocumentId' in where ? options.currentSource || null : options.previousSource || null,
    ),
    create: jest.fn((value: Record<string, unknown>) => value),
    save: jest.fn(async (value: Record<string, unknown>) => ({
      ...value,
      id: 'source-new',
      createdAt: new Date(),
      updatedAt: new Date(),
    })),
  };
  const bindingRepository = {
    findOne: jest.fn(async () => options.existingBinding || binding),
    create: jest.fn((value: Record<string, unknown>) => value),
    save: jest.fn(async (value: Record<string, unknown>) => ({
      ...binding,
      ...value,
      id: 'binding-new',
    })),
  };
  const logRepository = { save: jest.fn(async (value: unknown) => value) };
  const userRepository = { findOneBy: jest.fn(async () => ({ id: userId, status: 'ACTIVE' })) };
  const repositoryFor = (entity: unknown) =>
    entity === UserEntity
      ? userRepository
      : entity === LocalDocumentEntity
        ? localRepository
        : entity === BusinessDocumentBindingSourceEntity
          ? sourceRepository
          : entity === BusinessDocumentBindingEntity
            ? bindingRepository
            : logRepository;
  const manager = { getRepository: jest.fn(repositoryFor) };
  const db = {
    getRepository: jest.fn(repositoryFor),
    transaction: jest.fn(async (work: (manager: unknown) => unknown) => work(manager)),
  };
  const localDocuments = {
    getForCollaboration: jest.fn(async () => local),
  };
  const crm = { get: jest.fn(async () => owner) };
  const permissions = { hasPermission: jest.fn(async () => options.canUpdate ?? true) };
  const scopes = {
    assertCanAccess: jest.fn(async () => undefined),
    canAccess: jest.fn(async () => true),
  };
  const jitword = { createDocument: jest.fn(async () => ({ docId: 'jitword-new' })) };
  const service = new DocumentBindingsService(
    db as unknown as DataSource,
    crm as unknown as CrmService,
    {} as FinanceService,
    permissions as unknown as PermissionService,
    scopes as unknown as DataScopeService,
    { getTraceId: () => 'trace-1' } as TraceContextService,
    {} as JitwordSessionService,
    jitword as unknown as JitwordClient,
    undefined,
    undefined,
    undefined,
    localDocuments as unknown as LocalDocumentsService,
  );
  return { service, localDocuments, sourceRepository, bindingRepository, jitword };
}

describe('DOCX attachment to JitWord binding', () => {
  it('fails closed when the attachment is not authorized or importable', async () => {
    const h = setup();
    h.localDocuments.getForCollaboration.mockRejectedValueOnce(
      new ForbiddenException('只有 DOCX 附件可以导入协同编辑'),
    );
    await expect(
      h.service.createFromLocalDocument(
        { localDocumentId: 'local-v1', mode: 'NEW' },
        userId,
        'http://localhost:5173',
      ),
    ).rejects.toThrow('只有 DOCX 附件可以导入协同编辑');
    expect(h.jitword.createDocument).not.toHaveBeenCalled();
  });

  it('reuses the same JitWord document for repeated requests on one attachment version', async () => {
    const existingSource = {
      id: 'source-existing',
      bindingId: binding.id,
      localDocumentId: previous.rootId,
      localDocumentVersion: previous.version,
      localDocumentVersionId: previous.id,
      importMode: 'NEW',
      sha256: previous.sha256,
      status: 'IMPORTED',
    };
    const h = setup({
      currentSource: existingSource,
      existingBinding: binding,
    });
    const result = await h.service.createFromLocalDocument(
      { localDocumentId: previous.id, mode: 'NEW' },
      userId,
      'http://localhost:5173',
    );
    expect(result.binding).toEqual(binding);
    expect(result.importRequired).toBe(false);
    expect(h.jitword.createDocument).not.toHaveBeenCalled();
    expect(h.sourceRepository.save).not.toHaveBeenCalled();
  });

  it('allows a read-only business user to reopen an attachment already imported into the shared document', async () => {
    const existingSource = {
      id: 'source-existing',
      bindingId: binding.id,
      localDocumentId: previous.rootId,
      localDocumentVersion: previous.version,
      localDocumentVersionId: previous.id,
      importMode: 'NEW',
      sha256: previous.sha256,
      status: 'IMPORTED',
    };
    const h = setup({ currentSource: existingSource, existingBinding: binding, canUpdate: false });
    const result = await h.service.createFromLocalDocument(
      { localDocumentId: previous.id, mode: 'NEW' },
      userId,
      'http://localhost:5173',
    );
    expect(result.binding).toEqual(binding);
    expect(result.importRequired).toBe(false);
    expect(h.jitword.createDocument).not.toHaveBeenCalled();
  });

  it('lets a read-only user preview the original attachment while its first import is pending', async () => {
    const pendingSource = {
      id: 'source-pending',
      bindingId: binding.id,
      localDocumentId: previous.rootId,
      localDocumentVersion: previous.version,
      localDocumentVersionId: previous.id,
      importMode: 'NEW',
      sha256: previous.sha256,
      status: 'PENDING',
    };
    const h = setup({ currentSource: pendingSource, existingBinding: binding, canUpdate: false });
    const result = await h.service.createFromLocalDocument(
      { localDocumentId: previous.id, mode: 'NEW' },
      userId,
      'http://localhost:5173',
    );
    expect(result.binding).toEqual(binding);
    expect(result.importRequired).toBe(true);
    expect(result.source.status).toBe('PENDING');
    expect(h.jitword.createDocument).not.toHaveBeenCalled();
    expect(h.sourceRepository.save).not.toHaveBeenCalled();
  });

  it('still requires business update permission before creating a new shared document', async () => {
    const h = setup({ canUpdate: false });
    await expect(
      h.service.createFromLocalDocument(
        { localDocumentId: previous.id, mode: 'NEW' },
        userId,
        'http://localhost:5173',
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(h.jitword.createDocument).not.toHaveBeenCalled();
  });

  it('creates a separate JitWord document for a new local attachment version', async () => {
    const h = setup({ local: current });
    const result = await h.service.createFromLocalDocument(
      { localDocumentId: current.id, mode: 'NEW' },
      userId,
      'http://localhost:5173',
    );
    expect(h.jitword.createDocument).toHaveBeenCalledWith({
      actorId: userId,
      name: current.name,
      origin: 'http://localhost:5173',
    });
    expect(result.binding.docId).toBe('jitword-new');
    expect(h.sourceRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        localDocumentId: current.rootId,
        localDocumentVersion: 2,
        localDocumentVersionId: current.id,
        importMode: 'NEW',
      }),
    );
    expect(result.importRequired).toBe(true);
  });

  it('rejects reimporting a new CRM version into a previous documentId', async () => {
    const h = setup({ local: current });
    await expect(h.service.createFromLocalDocument(
      { localDocumentId: current.id, mode: 'REIMPORT_PREVIOUS' }, userId, 'http://localhost:5173',
    )).rejects.toThrow('必须创建独立在线文档');
    expect(h.jitword.createDocument).not.toHaveBeenCalled();
    expect(h.sourceRepository.save).not.toHaveBeenCalled();
  });
});
