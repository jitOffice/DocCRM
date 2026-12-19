import { ConfigService } from '@nestjs/config';
import { ForbiddenException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { strToU8, zipSync } from 'fflate';
import { DocumentSnapshotsService } from '../../src/documents/document-snapshots.service';
import { DocumentSnapshot, DocumentSaveState } from '../../src/documents/document-snapshot.entity';
import { BusinessDocumentBindingEntity } from '../../src/documents/business-document-binding.entity';
import { DocumentBindingsService } from '../../src/documents/document-bindings.service';
import { JitwordClient } from '../../src/jitword/jitword.client';
import { JitwordSessionService } from '../../src/jitword/jitword-session.service';

export function fixtureDocx(text = '合同正文') {
  const xml =
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    text
      .split('\n')
      .map(
        (t) =>
          '<w:p><w:r><w:t>' +
          t.replaceAll('&', '&amp;').replaceAll('<', '&lt;') +
          '</w:t></w:r></w:p>',
      )
      .join('') +
    '</w:body></w:document>';
  return Buffer.from(
    zipSync({
      'word/document.xml': strToU8(xml),
      '[Content_Types].xml': strToU8(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      ),
      '_rels/.rels': strToU8(
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      ),
    }),
  );
}
export async function snapshotFixture() {
  const root = await mkdtemp(join(tmpdir(), 'doccrm-snapshot-test-'));
  const bindingId = randomUUID(),
    actor = randomUUID(),
    other = randomUUID();
  const tables = new Map<unknown, Record<string, unknown>[]>();
  const rows = (type: unknown) => {
    if (!tables.has(type)) tables.set(type, []);
    return tables.get(type)!;
  };
  rows(BusinessDocumentBindingEntity).push({
    id: bindingId,
    status: 'ACTIVE',
    createdBy: other,
    businessType: 'contract',
    businessId: randomUUID(),
    docId: 'vendor-doc',
  });
  const matches = (r: Record<string, unknown>, where: Record<string, unknown>) =>
    Object.entries(where).every(([k, v]) =>
      v && typeof v === 'object' && '_type' in v
        ? (v as any)._type === 'lessThan'
          ? Number(r[k]) < (v as any)._value
          : (v as any)._value.includes(r[k])
        : r[k] === v,
    );
  let failCommit = false;
  const repository = (type: unknown) => ({
    create: (r: Record<string, unknown>) => ({ ...r }),
    save: async (r: Record<string, unknown>) => {
      if (failCommit && type === DocumentSnapshot) throw Error('Injected transaction failure');
      const list = rows(type);
      const key = type === DocumentSaveState ? 'bindingId' : 'id';
      const index = list.findIndex((x) => x[key] === r[key]);
      if (index < 0) list.push(structuredClone(r));
      else list[index] = structuredClone(r);
      return structuredClone(r);
    },
    insert: async (r: Record<string, unknown>) => {
      rows(type).push(structuredClone(r));
    },
    findOneBy: async (where: Record<string, unknown>) =>
      structuredClone(rows(type).find((r) => matches(r, where)) ?? null),
    findOneByOrFail: async (where: Record<string, unknown>) => {
      const r = rows(type).find((r) => matches(r, where));
      if (!r) throw Error('Missing fixture');
      return structuredClone(r);
    },
    findOne: async ({ where }: any) =>
      structuredClone(rows(type).find((r) => matches(r, where)) ?? null),
    find: async ({ where }: any) => structuredClone(rows(type).filter((r) => matches(r, where))),
  });
  let tail = Promise.resolve();
  const db = {
    getRepository: repository,
    createQueryRunner: () => ({
      hasTable: async () => true,
      hasColumn: async () => true,
      release: async () => undefined,
    }),
    transaction: async (fn: any) => {
      const prior = tail;
      let release!: () => void;
      tail = new Promise<void>((r) => {
        release = r;
      });
      await prior;
      const backup = [...tables].map(([k, v]) => [k, structuredClone(v)] as const);
      try {
        return await fn(db);
      } catch (error) {
        tables.clear();
        for (const [k, v] of backup) tables.set(k, v);
        throw error;
      } finally {
        release();
      }
    },
  };
  const grants: any[] = [],
    revoked: string[] = [],
    queued: any[] = [];
  const denied = new Set<string>();
  let bytes: Buffer = fixtureDocx(),
    failExport = false,
    failRender = false,
    enabled = true;
  const bindings = {
    authorizeSnapshot: async (id: string, user: string, write = false) => {
      if (id !== bindingId || denied.has(user) || (write && user !== actor))
        throw new ForbiddenException('无权访问文档');
      return rows(BusinessDocumentBindingEntity)[0];
    },
    issueExportSession: async (id: string, user: string, name: string, origin: string) => {
      await bindings.authorizeSnapshot(id, user, true);
      grants.push({ actor: user, name, origin });
      return { sessionId: randomUUID(), ticket: 'fixture-ticket' };
    },
  };
  let exportHook: (() => void) | undefined;
  const client = {
    status: () => ({ ticketIssuanceEnabled: enabled }),
    exportDocx: async () => {
      exportHook?.();
      if (failExport) throw Error('Private upstream failure');
      return bytes;
    },
    renderDocx: async ({ content }: { content: unknown }) => {
      if (failRender) throw Error('Private renderer failure');
      const readText = (node: any): string =>
        node?.type === 'text'
          ? String(node.text ?? '')
          : node?.type === 'hardBreak' || node?.type === 'pageBreak'
            ? '\\n'
            : Array.isArray(node?.content)
              ? node.content.map(readText).join('')
              : '';
      const documentText = readText(content).trim();
      return fixtureDocx(documentText);
    },
  };
  const sessions = {
    revokeOwnSession: async (_binding: string, session: string) => {
      revoked.push(session);
    },
  };
  let failQueue = false;
  const queue = {
    add: async (...args: any[]) => {
      if (failQueue) throw Error('Offline queue unavailable');
      queued.push(args);
    },
  };
  const service = new DocumentSnapshotsService(
    db as unknown as DataSource,
    bindings as unknown as DocumentBindingsService,
    client as unknown as JitwordClient,
    sessions as unknown as JitwordSessionService,
    new ConfigService({ DOCUMENT_STORAGE_DIR: root }),
    queue as any,
  );
  return {
    service,
    db,
    bindingId,
    actor,
    other,
    rows,
    denied,
    grants,
    revoked,
    queued,
    root,
    setQueueFail: (value: boolean) => {
      failQueue = value;
    },
    setExportHook: (hook: () => void) => {
      exportHook = hook;
    },
    setBytes: (b: Buffer) => {
      bytes = b;
    },
    setFail: (v: boolean) => {
      failExport = v;
      failRender = v;
    },
    setExportFail: (v: boolean) => {
      failExport = v;
    },
    setCommitFail: (v: boolean) => {
      failCommit = v;
    },
    setEnabled: (v: boolean) => {
      enabled = v;
    },
    request: (key = 'event-1', text = '合同正文', contentJson?: string) =>
      service.request(bindingId, actor, '当前用户', 'http://localhost:5173', {
        eventKey: key,
        expectedText: text,
        contentJson,
      }),
    cleanup: async () => {
      service.onModuleDestroy();
      if (!root.startsWith(join(tmpdir(), 'doccrm-snapshot-test-'))) throw Error('Unsafe cleanup');
      await rm(root, { recursive: true, force: true });
    },
  };
}
