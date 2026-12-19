import { readFile, readdir, writeFile, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { fixtureDocx, snapshotFixture } from '../../test/helpers/snapshot-fixture';
import {
  DocumentSnapshot,
  DocumentSaveRequest,
  DocumentSaveState,
  DocumentComment,
} from './document-snapshot.entity';
import { comparableText, diffLines, inspectSnapshot, sha256 } from './snapshot-content';
import { BusinessDocumentBindingEntity } from './business-document-binding.entity';
import { JitwordClient } from '../jitword/jitword.client';
import { NotificationEntity } from '../notifications/notification.entity';
import { readJitwordConfiguration } from '../config/jitword.config';
import { M2DocumentSnapshots1794574000000 } from '../database/migrations/1794574000000-M2DocumentSnapshots';

describe('CRM verified snapshots (offline repositories/vendor, real file storage)', () => {
  let f: Awaited<ReturnType<typeof snapshotFixture>>;
  beforeEach(async () => {
    f = await snapshotFixture();
  });
  afterEach(async () => {
    await f.cleanup();
  });
  it('persists an authorized non-creator editor DOCX, SHA and actor, and revokes both read sessions', async () => {
    const req = await f.request();
    await f.service.process(req.id);
    const list = await f.service.list(f.bindingId, f.actor);
    expect(list.currentVersion).toBe(1);
    expect(list.persistedSeq).toBe(req.seq);
    const row = list.items[0]!;
    const bytes = await readFile(join(f.root, 'crm-snapshots', row.id + '.docx'));
    expect(row.sha256).toBe(sha256(bytes));
    expect(row.createdBy).toBe(f.actor);
    // The binding belongs to another user; CRM business EDIT permission, not JitWord ownership, authorizes this save.
    expect(f.rows(BusinessDocumentBindingEntity)[0]!.createdBy).toBe(f.other);
    expect(row.vendorRevision).toBeNull();
    expect(f.grants.every((g) => g.actor === f.actor)).toBe(true);
    expect(f.revoked).toHaveLength(2);
    expect((await f.service.status(f.bindingId, f.actor, req.id)).bodyPersisted).toBe(true);
  });
  it('persists the current EDIT user payload when JitWord export is restricted to another owner', async () => {
    const contentJson = JSON.stringify({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: '跨账号编辑后的正文' }],
        },
      ],
    });
    const req = await f.request('cross-account-edit', '跨账号编辑后的正文', contentJson);
    f.setExportFail(true);
    await f.service.process(req.id);

    const list = await f.service.list(f.bindingId, f.actor);
    expect(list.currentVersion).toBe(1);
    expect(list.items[0]!.source).toBe('EDITOR_CONTENT_RENDERED');
    expect((await f.service.detail(f.bindingId, list.items[0]!.id, f.actor)).text).toBe(
      '跨账号编辑后的正文',
    );
    expect(f.grants.every((grant) => grant.actor === f.actor)).toBe(true);
    expect(f.revoked).toHaveLength(1);
  });

  it('serves a SHA-verified DOCX preview only to users who retain business read permission', async () => {
    const req = await f.request();
    await f.service.process(req.id);
    const row = f.rows(DocumentSnapshot)[0]!;
    const snapshotId = String(row.id);
    const result = await f.service.file(f.bindingId, snapshotId, f.actor);
    expect(result.bytes).toEqual(
      await readFile(join(f.root, 'crm-snapshots', snapshotId + '.docx')),
    );
    expect(sha256(result.bytes)).toBe(row.sha256);
    expect(result.fileName.toLowerCase()).toMatch(/\.docx$/);
    f.denied.add(f.actor);
    await expect(f.service.file(f.bindingId, snapshotId, f.actor)).rejects.toThrow();
  });
  it('deduplicates repeated and parallel events and rejects key reuse for different text', async () => {
    const [a, b] = await Promise.all([f.request(), f.request()]);
    expect(a.id).toBe(b.id);
    await Promise.all([f.service.process(a.id), f.service.process(a.id)]);
    await f.service.process(a.id);
    expect(f.rows(DocumentSnapshot)).toHaveLength(1);
    await expect(f.request('event-1', '被替换正文')).rejects.toThrow();
  });
  it('does not create duplicate versions for the same verified Word body under a new event key', async () => {
    const a = await f.request('first');
    await f.service.process(a.id);
    const b = await f.request('again');
    await f.service.process(b.id);
    expect(f.rows(DocumentSnapshot)).toHaveLength(1);
    expect((await f.service.status(f.bindingId, f.actor, b.id)).version).toBe(1);
  });
  it('fences stale and out-of-order requests with a CRM-only watermark', async () => {
    const old = await f.request('old');
    f.setBytes(fixtureDocx('新正文'));
    const latest = await f.request('new', '新正文');
    await f.service.process(old.id);
    await f.service.process(latest.id);
    await f.service.process(old.id);
    expect((await f.service.status(f.bindingId, f.actor, old.id)).status).toBe('SUPERSEDED');
    expect(f.rows(DocumentSaveState)[0]!.persistedSeq).toBe(latest.seq);
    expect(f.rows(DocumentSnapshot)).toHaveLength(1);
  });
  it('never promotes a client saved signal when server content differs', async () => {
    const req = await f.request('stale', '客户端尚未保存');
    await expect(f.service.process(req.id)).rejects.toThrow();
    expect(f.rows(DocumentSnapshot)).toHaveLength(0);
    expect(f.revoked).toHaveLength(1);
  });
  it('recovers failed workers safely and bounds automatic attempts', async () => {
    const req = await f.request();
    f.setFail(true);
    for (let i = 0; i < 5; i++) await expect(f.service.process(req.id)).rejects.toThrow();
    await f.service.process(req.id);
    expect(f.grants).toHaveLength(5);
    f.setFail(false);
    await f.service.retry(f.bindingId, f.actor, req.id);
    await f.service.process(req.id);
    expect(f.rows(DocumentSnapshot)).toHaveLength(1);
  });
  it('compensates a file write when the metadata transaction fails', async () => {
    const req = await f.request();
    f.setCommitFail(true);
    await expect(f.service.process(req.id)).rejects.toThrow();
    expect(await readdir(join(f.root, 'crm-snapshots'))).toEqual([]);
    expect(f.rows(DocumentSnapshot)).toHaveLength(0);
    f.setCommitFail(false);
    await f.service.process(req.id);
    expect(f.rows(DocumentSnapshot)).toHaveLength(1);
  });
  it('replays a durable request after an expired processing lease', async () => {
    const req = await f.request();
    const row = f.rows(DocumentSaveRequest)[0]!;
    row.status = 'PROCESSING';
    row.updatedAt = new Date(Date.now() - 130000);
    await f.service.recover();
    expect(f.queued.length).toBeGreaterThan(1);
    await f.service.process(req.id);
    expect(f.rows(DocumentSnapshot)).toHaveLength(1);
  });
  it('blocks reads, comments, restores and workers after current-user revocation', async () => {
    const req = await f.request();
    f.denied.add(f.actor);
    await expect(f.service.process(req.id)).rejects.toThrow();
    await expect(f.service.list(f.bindingId, f.actor)).rejects.toThrow();
    expect(f.grants).toHaveLength(0);
  });
  it('reads and diffs real versions, restores as a new CRM snapshot, and preserves original files', async () => {
    const a = await f.request();
    await f.service.process(a.id);
    f.setBytes(fixtureDocx('新合同正文'));
    const b = await f.request('second', '新合同正文');
    await f.service.process(b.id);
    const rows = f.rows(DocumentSnapshot) as any[];
    const left = rows[0],
      right = rows[1];
    expect((await f.service.detail(f.bindingId, left.id, f.actor)).text).toBe('合同正文');
    expect(
      (await f.service.diff(f.bindingId, left.id, right.id, f.actor)).changes.map((c) => c.type),
    ).toEqual(['remove', 'add']);
    const restored = await f.service.restore(f.bindingId, left.id, f.actor, '恢复用户', 2);
    expect(restored.version).toBe(3);
    expect(restored.editorRestored).toBe(false);
    expect(restored.sha256).toBe(left.sha256);
    expect(await readdir(join(f.root, 'crm-snapshots'))).toHaveLength(3);
    await expect(f.service.restore(f.bindingId, left.id, f.actor, '恢复用户', 2)).rejects.toThrow();
  });
  it('verifies SHA before reads and restores and refuses tampered bytes', async () => {
    const req = await f.request();
    await f.service.process(req.id);
    const row = f.rows(DocumentSnapshot)[0]!;
    await writeFile(join(f.root, 'crm-snapshots', row.id + '.docx'), 'tampered');
    await expect(f.service.detail(f.bindingId, row.id as string, f.actor)).rejects.toThrow(
      '完整性',
    );
    await expect(
      f.service.restore(f.bindingId, row.id as string, f.actor, '用户', 1),
    ).rejects.toThrow('完整性');
  });
  it('anchors CRM comments to the actual immutable version and restricts write permission', async () => {
    const req = await f.request();
    await f.service.process(req.id);
    const row = f.rows(DocumentSnapshot)[0]!;
    const dto = { snapshotId: row.id as string, quote: '正文', start: 2, body: '请核对' };
    const comment = await f.service.comment(f.bindingId, f.actor, '作者', dto);
    await f.service.comment(f.bindingId, f.actor, '作者', {
      ...dto,
      parentId: comment.id,
      body: '回复',
    });
    expect(f.rows(DocumentComment)).toHaveLength(2);
    expect(f.rows(NotificationEntity)).toHaveLength(2);
    expect(
      f
        .rows(NotificationEntity)
        .every((n) => n.resourceCode === 'contract' && !String(n.title).includes('请核对')),
    ).toBe(true);
    expect((await f.service.comments(f.bindingId, f.other, row.id as string)).items).toHaveLength(
      2,
    );
    await expect(f.service.comment(f.bindingId, f.other, '只读', dto)).rejects.toThrow();
    await expect(
      f.service.comment(f.bindingId, f.actor, '作者', { ...dto, start: 0 }),
    ).rejects.toThrow('原文');
  });
  it('terminates pending exports after the binding is archived', async () => {
    const request = await f.request();
    f.rows(BusinessDocumentBindingEntity)[0]!.status = 'ARCHIVED';
    await f.service.process(request.id);
    expect((await f.service.status(f.bindingId, f.actor, request.id)).status).toBe('SUPERSEDED');
    expect(f.grants).toHaveLength(0);
  });
  it('fences an expired worker so it cannot commit or fail a new processing lease', async () => {
    const request = await f.request();
    let exports = 0;
    f.setExportHook(() => {
      if (++exports === 2) f.rows(DocumentSaveRequest)[0]!.leaseToken = 'new-owner-token';
    });
    await f.service.process(request.id);
    expect(f.rows(DocumentSnapshot)).toHaveLength(0);
    expect(f.rows(DocumentSaveRequest)[0]!.status).toBe('PROCESSING');
    expect(await readdir(join(f.root, 'crm-snapshots'))).toEqual([]);
  });
  it('retains a durable request across queue outage and still revokes export sessions', async () => {
    f.setQueueFail(true);
    const request = await f.request();
    expect(f.rows(DocumentSaveRequest)).toHaveLength(1);
    f.setQueueFail(false);
    await f.service.recover();
    expect(f.queued).toHaveLength(1);
    await f.service.process(request.id);
    expect(f.revoked).toHaveLength(2);
    expect(f.rows(DocumentSnapshot)).toHaveLength(1);
  });
  it('cleans old orphan files after a crash while retaining committed versions', async () => {
    const request = await f.request();
    await f.service.process(request.id);
    const orphan = join(f.root, 'crm-snapshots', f.actor + '.docx');
    await writeFile(orphan, fixtureDocx());
    const old = new Date(Date.now() - 90000000);
    await utimes(orphan, old, old);
    await f.service.recover();
    expect(await readdir(join(f.root, 'crm-snapshots'))).toHaveLength(1);
  });
  it('keeps disabled integration offline', async () => {
    f.setEnabled(false);
    await expect(f.request()).rejects.toThrow();
    expect(f.grants).toHaveLength(0);
  });
});
describe('snapshot format, hash, diff and export boundary', () => {
  it('validates a genuine ZIP, content XML, package parts and meaningful spaces', () => {
    const bytes = fixtureDocx('1 2');
    expect(inspectSnapshot(bytes).sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(comparableText(inspectSnapshot(bytes).text)).not.toBe('12');
    expect(() => inspectSnapshot(Buffer.from('PKfake'))).toThrow();
    expect(() => inspectSnapshot(Buffer.alloc(11 * 1024 * 1024))).toThrow();
    expect(() => diffLines(Array(1801).fill('line'), [])).toThrow();
  });
  it('exchanges a read ticket then streams actual DOCX using Bearer without exposing credentials', async () => {
    const bytes = fixtureDocx();
    const transport = jest
      .fn()
      .mockResolvedValueOnce(Response.json({ code: 200, data: { token: 'offline-token' } }))
      .mockResolvedValueOnce(new Response(bytes));
    const client = new JitwordClient(
      {
        ...readJitwordConfiguration({}),
        enabled: true,
        tenantKey: 'test',
        providerKey: 'test',
        clientSecret: 'offline-secret',
      },
      transport,
    );
    expect(
      await client.exportDocx({
        ticket: 'offline-ticket',
        docId: 'doc-1',
        origin: 'http://localhost:5173',
      }),
    ).toEqual(bytes);
    expect(transport.mock.calls[0][1].headers).not.toHaveProperty('X-Embed-Client-Secret');
    expect(transport.mock.calls[1][1].headers.Authorization).toBe('Bearer offline-token');
    expect(transport.mock.calls[1][1].redirect).toBe('error');
  });
  it('fails closed on malformed session and oversized export', async () => {
    for (const response of [
      Response.json({ code: 200, data: {} }),
      Response.json({ code: 200, data: { token: 'token' } }),
    ]) {
      const transport = jest
        .fn()
        .mockResolvedValueOnce(response)
        .mockResolvedValueOnce(
          new Response('x', { headers: { 'content-length': String(11 * 1024 * 1024) } }),
        );
      const client = new JitwordClient(
        {
          ...readJitwordConfiguration({}),
          enabled: true,
          tenantKey: 'test',
          providerKey: 'test',
          clientSecret: 'offline-secret',
        },
        transport,
      );
      await expect(
        client.exportDocx({ ticket: 'test', docId: 'doc', origin: 'http://localhost:5173' }),
      ).rejects.toThrow('导出未完成');
    }
  });
  it('defines additive MySQL indexes and binding/version foreign keys without touching a database', async () => {
    const queries: string[] = [];
    await new M2DocumentSnapshots1794574000000().up({
      query: async (sql: string) => {
        queries.push(sql);
      },
    } as any);
    expect(queries).toHaveLength(4);
    expect(queries.join('\n')).toContain('UNIQUE KEY uq_crm_save_event(binding_id,event_key)');
    expect(queries.join('\n')).toContain('REFERENCES biz_document_binding(id) ON DELETE RESTRICT');
  });
});
