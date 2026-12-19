import type { DataSource } from 'typeorm';
import {
  ConflictException,
  ForbiddenException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DocumentBindingsService } from './document-bindings.service';
import { BusinessDocumentBindingEntity } from './business-document-binding.entity';
import { BusinessDocumentBindingSourceEntity } from './business-document-binding-source.entity';
import { UserEntity } from '../database/entities/user.entity';
import type { CrmService } from '../crm/crm.service';
import type { FinanceService } from '../finance/finance.service';
import type { PermissionService } from '../rbac/permission.service';
import type { DataScopeService } from '../rbac/data-scope.service';
import type { TraceContextService } from '../common/utils/trace-context.service';
import type {
  JitwordSessionService,
  CreateJitwordSessionInput,
} from '../jitword/jitword-session.service';
import type { JitwordClient } from '../jitword/jitword.client';
import type { LocalDocumentsService } from './local-documents.service';

// The real provider export round-trip is replaced with a deterministic text extractor so the
// fidelity handling (a warning, never a hard failure) can be exercised without live integration.
jest.mock('./document-parser', () => ({
  parseDocument: (_format: string, bytes: Buffer) => [{ text: bytes.toString('utf8') }],
}));

const userId = 'current-user';
const binding = {
  id: 'binding-1',
  businessType: 'customer',
  businessId: 'customer-1',
  docId: 'jitword-doc-1',
  status: 'ACTIVE',
};
const attachment = {
  id: 'local-v1',
  rootId: 'local-root',
  businessType: 'customer',
  businessId: 'customer-1',
  version: 1,
  sha256: 'a'.repeat(64),
  format: 'docx',
  status: 'READY',
};

function sourceRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'source-1',
    bindingId: 'binding-1',
    localDocumentId: attachment.rootId,
    localDocumentVersion: attachment.version,
    localDocumentVersionId: attachment.id,
    importMode: 'NEW',
    sha256: attachment.sha256,
    status: 'IMPORTING',
    importAttemptId: 'attempt-1',
    importActorId: userId,
    importLeaseUntil: new Date(Date.now() + 120_000),
    errorCode: null,
    importedAt: null,
    ...overrides,
  };
}

function setup(
  options: {
    source?: Record<string, unknown> | null;
    persisted?: string;
    exportThrows?: boolean;
    canView?: boolean;
    canUpdate?: boolean;
  } = {},
) {
  const row = options.source === undefined ? sourceRow() : options.source;
  const sourceRepository = {
    findOne: jest.fn(async () => row),
    create: jest.fn((value: Record<string, unknown>) => value),
    save: jest.fn(async (value: Record<string, unknown>) => value),
    update: jest.fn(async () => ({ affected: 1 })),
  };
  const bindingRepository = {
    findOne: jest.fn(async () => (options.canView === false ? null : binding)),
    findOneBy: jest.fn(async () => binding),
    create: jest.fn((value: Record<string, unknown>) => value),
    save: jest.fn(async (value: Record<string, unknown>) => value),
  };
  const userRepository = { findOneBy: jest.fn(async () => ({ id: userId, status: 'ACTIVE' })) };
  const logRepository = { save: jest.fn(async (value: unknown) => value) };
  const repositoryFor = (entity: unknown) =>
    entity === UserEntity
      ? userRepository
      : entity === BusinessDocumentBindingSourceEntity
        ? sourceRepository
        : entity === BusinessDocumentBindingEntity
          ? bindingRepository
          : logRepository;
  const manager = { getRepository: jest.fn(repositoryFor) };
  const db = {
    getRepository: jest.fn(repositoryFor),
    transaction: jest.fn(async (work: (m: unknown) => unknown) => work(manager)),
  };
  const localDocuments = {
    getForCollaboration: jest.fn(async () => attachment),
    collaborationFile: jest.fn(async () => ({ bytes: Buffer.from('HELLO', 'utf8') })),
  };
  const crm = {
    get: jest.fn(async () => ({
      id: 'customer-1',
      ownerId: 'owner-1',
      departmentId: null,
      teamId: null,
      status: 'ACTIVE',
    })),
  };
  const permissions = { hasPermission: jest.fn(async () => options.canUpdate ?? true) };
  const scopes = {
    assertCanAccess: jest.fn(async () => undefined),
    canAccess: jest.fn(async () => true),
  };
  const sessions = {
    issueForBinding: jest.fn(async (input: CreateJitwordSessionInput) => ({
      sessionId: 'export-session',
      ticket: 'export-ticket',
      expiresIn: 60,
      permission: await input.authorize(),
    })),
    revokeOwnSession: jest.fn(async () => ({ sessionId: 'export-session', status: 'REVOKED' })),
    revokeForBinding: jest.fn(async () => undefined),
  };
  const jitword = {
    exportDocx: jest.fn(async () => {
      if (options.exportThrows) throw new ServiceUnavailableException('导出服务不可用');
      return Buffer.from(options.persisted ?? 'HELLO', 'utf8');
    }),
  };
  const loggerWarn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  const service = new DocumentBindingsService(
    db as unknown as DataSource,
    crm as unknown as CrmService,
    crm as unknown as FinanceService,
    permissions as unknown as PermissionService,
    scopes as unknown as DataScopeService,
    { getTraceId: () => 'trace-1' } as TraceContextService,
    sessions as unknown as JitwordSessionService,
    jitword as unknown as JitwordClient,
    undefined,
    undefined,
    undefined,
    localDocuments as unknown as LocalDocumentsService,
  );
  return { service, db, sourceRepository, sessions, jitword, localDocuments, loggerWarn };
}

describe('Local attachment import lifecycle (unit doubles)', () => {
  afterEach(() => jest.restoreAllMocks());

  const complete = (h: ReturnType<typeof setup>) =>
    h.service.completeLocalDocumentImport(
      'binding-1',
      'source-1',
      userId,
      'attempt-1',
      'http://localhost:5173',
    );

  it('confirms import when the JitWord save succeeded even if the export round-trip text differs', async () => {
    const h = setup({ persisted: 'DIFFERENT-TEXT' });
    const result = await complete(h);
    expect(result.status).toBe('IMPORTED');
    // The save receipt confirms import; the round-trip is downgraded to a fidelity warning.
    expect(h.loggerWarn).toHaveBeenCalledWith(
      expect.objectContaining({ stage: 'local-import-verify', fidelity: 'MISMATCH' }),
    );
    expect(h.sourceRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'IMPORTED' }),
    );
  });

  it('still confirms import when the export round-trip audit is unavailable', async () => {
    const h = setup({ exportThrows: true });
    const result = await complete(h);
    expect(result.status).toBe('IMPORTED');
    expect(h.loggerWarn).toHaveBeenCalledWith(
      expect.objectContaining({ stage: 'local-import-verify', fidelity: 'AUDIT_UNAVAILABLE' }),
    );
    expect(h.sessions.revokeOwnSession).toHaveBeenCalled();
  });

  it('confirms import without warning when the round-trip text matches exactly', async () => {
    const h = setup({ persisted: 'HELLO' });
    const result = await complete(h);
    expect(result.status).toBe('IMPORTED');
    expect(h.loggerWarn).not.toHaveBeenCalledWith(
      expect.objectContaining({ fidelity: expect.stringMatching(/MISMATCH|AUDIT_UNAVAILABLE/) }),
    );
  });

  it('rejects confirmation when the import lease has expired', async () => {
    const h = setup({ source: sourceRow({ importLeaseUntil: new Date(Date.now() - 1000) }) });
    await expect(complete(h)).rejects.toThrow(ConflictException);
    expect(h.jitword.exportDocx).not.toHaveBeenCalled();
  });

  it('rejects confirmation when another actor or attempt owns the lease', async () => {
    const h = setup({ source: sourceRow({ importActorId: 'someone-else' }) });
    await expect(complete(h)).rejects.toThrow('在线文档初始化凭证已失效');
  });

  it('requires update authorization before confirming import', async () => {
    const h = setup({ canUpdate: false });
    await expect(complete(h)).rejects.toThrow(ForbiddenException);
    expect(h.sourceRepository.save).not.toHaveBeenCalled();
  });

  it('starts an import and bounds a concurrent active lease', async () => {
    const fresh = setup({ source: sourceRow({ status: 'PENDING', importAttemptId: null }) });
    await expect(
      fresh.service.startLocalDocumentImport('binding-1', 'source-1', userId),
    ).resolves.toEqual(expect.objectContaining({ importAttemptId: expect.any(String) }));
    expect(fresh.sourceRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'IMPORTING', importActorId: userId }),
    );

    const busy = setup({ source: sourceRow({ status: 'IMPORTING' }) });
    await expect(
      busy.service.startLocalDocumentImport('binding-1', 'source-1', userId),
    ).rejects.toThrow(ConflictException);
  });

  it('records a bounded FAILED state when an import is abandoned', async () => {
    const h = setup();
    await expect(
      h.service.failLocalDocumentImport('binding-1', 'source-1', userId, 'attempt-1'),
    ).resolves.toEqual({ status: 'FAILED' });
    expect(h.sourceRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'IMPORTING', importActorId: userId, importAttemptId: 'attempt-1' }),
      expect.objectContaining({ status: 'FAILED', errorCode: 'IMPORT_NOT_CONFIRMED' }),
    );
  });
});
