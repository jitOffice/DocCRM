import { createHash } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { readFile } from 'node:fs/promises';
import { LocalDocumentsService } from './local-documents.service';
import { DocumentParseError, parseDocument } from './document-parser';
import { LocalDocumentEntity } from './local-document.entity';
import type { CrmService } from '../crm/crm.service';
import type { FinanceService } from '../finance/finance.service';
import type { DeliveryService } from '../operations/delivery.service';
import type { PermissionService } from '../rbac/permission.service';
import type { DataScopeService } from '../rbac/data-scope.service';
import type { TraceContextService } from '../common/utils/trace-context.service';
import type { ConfigService } from '@nestjs/config';
import type { Queue } from 'bull';

// Deterministic parser: the real DOCX/XML decoding is exercised in document-parser.spec.ts.
// Here only the process() lifecycle (READY vs bounded FAILED with a stage code) matters.
jest.mock('./document-parser', () => {
  const actual = jest.requireActual('./document-parser');
  return { ...actual, parseDocument: jest.fn() };
});
jest.mock('node:fs/promises', () => ({
  readFile: jest.fn(),
  writeFile: jest.fn(),
  mkdir: jest.fn(),
  rm: jest.fn(),
}));

const documentId = '00000000-0000-4000-8000-000000000001';
const fileBytes = Buffer.from('HELLO WORLD', 'utf8');
const realHash = createHash('sha256').update(fileBytes).digest('hex');

function setup(options: { sha256?: string } = {}) {
  const stored = {
    id: documentId,
    generation: 1,
    status: 'PENDING' as string,
    format: 'txt' as string,
    sha256: options.sha256 ?? realHash,
    parseAttempts: 0,
    errorCode: null as string | null,
    chunkCount: 0,
  };
  const docRepository = {
    findOne: jest.fn(async () => ({ ...stored })),
    findOneOrFail: jest.fn(async () => stored),
    save: jest.fn(async (value: Record<string, unknown>) => {
      Object.assign(stored, value);
      return stored;
    }),
  };
  const chunkRepository = { delete: jest.fn(async () => undefined), insert: jest.fn(async () => undefined) };
  const updateSet: { value?: unknown } = {};
  const updateBuilder: Record<string, unknown> = {};
  updateBuilder.update = () => updateBuilder;
  updateBuilder.set = (value: unknown) => {
    updateSet.value = value;
    return updateBuilder;
  };
  updateBuilder.where = () => updateBuilder;
  updateBuilder.execute = jest.fn(async () => {
    Object.assign(stored, updateSet.value);
    return { affected: 1 };
  });
  const manager = {
    getRepository: jest.fn((entity: unknown) =>
      entity === LocalDocumentEntity ? docRepository : chunkRepository,
    ),
  };
  const db = {
    transaction: jest.fn(async (work: (m: unknown) => unknown) => work(manager)),
    getRepository: jest.fn(() => ({ createQueryBuilder: () => updateBuilder })),
  };
  const service = new LocalDocumentsService(
    db as unknown as DataSource,
    {} as CrmService,
    {} as FinanceService,
    {} as DeliveryService,
    {} as PermissionService,
    {} as DataScopeService,
    { getTraceId: () => 'trace-1' } as TraceContextService,
    { get: () => '/tmp/doc-crm-documents' } as unknown as ConfigService,
    { add: jest.fn() } as unknown as Queue,
  );
  return { service, stored, docRepository, chunkRepository, updateBuilder };
}

describe('Local document parse worker lifecycle (unit doubles)', () => {
  const mockReadFile = readFile as unknown as jest.Mock;
  const mockParse = parseDocument as unknown as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    mockReadFile.mockResolvedValue(fileBytes);
  });

  // Scenario A: a successfully read and parsed attachment becomes READY.
  it('marks a fully processed attachment as READY with its chunk count', async () => {
    mockParse.mockReturnValue([
      { ordinal: 0, locator: '第 1 段', text: 'HELLO' },
      { ordinal: 1, locator: '第 2 段', text: 'WORLD' },
    ]);
    const h = setup();
    await expect(h.service.process(documentId, 1)).resolves.toBeUndefined();
    expect(h.stored.status).toBe('READY');
    expect(h.stored.chunkCount).toBe(2);
    expect(h.stored.errorCode).toBeNull();
    expect(h.chunkRepository.insert).toHaveBeenCalledTimes(1);
  });

  // Scenario G: download-stage failure is bounded as FAILED + FILE_UNAVAILABLE, never a stuck state.
  it('records a bounded FAILED state when the stored file cannot be read', async () => {
    mockReadFile.mockRejectedValue(new Error('ENOENT'));
    const h = setup();
    await expect(h.service.process(documentId, 1)).rejects.toThrow('FILE_UNAVAILABLE');
    expect(h.stored.status).toBe('FAILED');
    expect(h.stored.errorCode).toBe('FILE_UNAVAILABLE');
    expect(mockParse).not.toHaveBeenCalled();
  });

  // Scenario G: integrity failure is distinguished from download and parse stages.
  it('records FAILED with INTEGRITY_MISMATCH when the checksum no longer matches', async () => {
    mockParse.mockReturnValue([{ ordinal: 0, locator: '第 1 段', text: 'x' }]);
    const h = setup({ sha256: 'f'.repeat(64) });
    await expect(h.service.process(documentId, 1)).rejects.toThrow('INTEGRITY_MISMATCH');
    expect(h.stored.status).toBe('FAILED');
    expect(h.stored.errorCode).toBe('INTEGRITY_MISMATCH');
    expect(h.chunkRepository.insert).not.toHaveBeenCalled();
  });

  // Scenario G: parser failure keeps the safe DocumentParseError code, not a generic crash.
  it('records FAILED with the parser code when content parsing fails', async () => {
    mockParse.mockImplementation(() => {
      throw new DocumentParseError('NO_TEXT');
    });
    const h = setup();
    await expect(h.service.process(documentId, 1)).rejects.toThrow('NO_TEXT');
    expect(h.stored.status).toBe('FAILED');
    expect(h.stored.errorCode).toBe('NO_TEXT');
  });

  it('is a no-op for a stale generation so reprocessed jobs cannot double-apply', async () => {
    mockParse.mockReturnValue([{ ordinal: 0, locator: '第 1 段', text: 'x' }]);
    const h = setup();
    await expect(h.service.process(documentId, 2)).resolves.toBeUndefined();
    expect(mockReadFile).not.toHaveBeenCalled();
    expect(h.chunkRepository.insert).not.toHaveBeenCalled();
  });
});
