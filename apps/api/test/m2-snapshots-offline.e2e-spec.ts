/** Offline Nest HTTP integration. No AppModule, environment loading, database,
 * Redis or vendor connection. Existing m2-jitword-offline suite covers real JWT. */
import { Test } from '@nestjs/testing';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { DocumentSnapshotsController } from '../src/documents/document-snapshots.controller';
import { DocumentSnapshotsService } from '../src/documents/document-snapshots.service';
import { snapshotFixture, fixtureDocx } from './helpers/snapshot-fixture';

describe('CRM snapshot HTTP integration (offline infrastructure)', () => {
  let app: INestApplication, base: string, f: Awaited<ReturnType<typeof snapshotFixture>>;
  beforeEach(async () => {
    f = await snapshotFixture();
    const module = await Test.createTestingModule({
      controllers: [DocumentSnapshotsController],
      providers: [
        { provide: DocumentSnapshotsService, useValue: f.service },
        {
          provide: APP_GUARD,
          useValue: {
            canActivate: (ctx: any) => {
              const req = ctx.switchToHttp().getRequest();
              if (!['editor', 'viewer'].includes(req.headers['x-offline-actor'])) return false;
              req.authUser = {
                id: req.headers['x-offline-actor'] === 'editor' ? f.actor : f.other,
                displayName: '离线用户',
              };
              return true;
            },
          },
        },
      ],
    }).compile();
    app = module.createNestApplication({ logger: false });
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }),
    );
    await app.listen(0, '127.0.0.1');
    base = (await app.getUrl()) + '/documents/bindings/' + f.bindingId + '/snapshots';
  });
  afterEach(async () => {
    await app.close();
    await f.cleanup();
  });
  const call = async (path = '', method = 'GET', body?: object, actor = 'editor') => {
    const r = await fetch(base + path, {
      method,
      headers: {
        'x-offline-actor': actor,
        'content-type': 'application/json',
        origin: 'http://localhost:5173',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return {
      status: r.status,
      body: (await r.json()) as any,
      cache: r.headers.get('cache-control'),
    };
  };
  it('saves contract body twice, reads history, compares and restores without overwriting', async () => {
    const a = await call('/save', 'POST', { eventKey: 'a', expectedText: '合同正文' });
    expect(a.status).toBe(201);
    expect(a.cache).toBe('no-store');
    await f.service.process(a.body.id);
    f.setBytes(fixtureDocx('合同第二版'));
    const b = await call('/save', 'POST', { eventKey: 'b', expectedText: '合同第二版' });
    await f.service.process(b.body.id);
    const list = await call();
    expect(list.body.items).toHaveLength(2);
    const [left, right] = list.body.items;
    expect((await call('/' + left.id)).body.text).toBe('合同正文');
    expect((await call('/diff?from=' + left.id + '&to=' + right.id)).body.changes).toHaveLength(2);
    const restored = await call('/' + left.id + '/restore', 'POST', { expectedCurrentVersion: 2 });
    expect(restored.body.version).toBe(3);
    expect(restored.body.editorRestored).toBe(false);
  });
  it('accepts the full editor JSON, verifies the exported DOCX and persists a new CRM version', async () => {
    const contentJson = JSON.stringify({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: '合同正文' }],
        },
      ],
    });
    const request = await call('/save', 'POST', {
      eventKey: 'structured-body',
      expectedText: '合同正文',
      contentJson,
    });
    expect(request.status).toBe(201);
    await f.service.process(request.body.id);
    const list = await call();
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0].version).toBe(1);
    expect(list.body.items[0].source).toBe('SERVER_EXPORT_VERIFIED');
    expect((await call('/' + list.body.items[0].id)).body.text).toBe('合同正文');
  });
  it('deduplicates events, recovers failed workers and blocks revoked users over HTTP', async () => {
    const dto = { eventKey: 'same', expectedText: '合同正文' };
    const a = await call('/save', 'POST', dto);
    const b = await call('/save', 'POST', dto);
    expect(a.body.id).toBe(b.body.id);
    f.setFail(true);
    await expect(f.service.process(a.body.id)).rejects.toThrow();
    f.setFail(false);
    expect((await call('/requests/' + a.body.id + '/retry', 'POST')).status).toBe(201);
    await f.service.process(a.body.id);
    f.denied.add(f.actor);
    expect((await call()).status).toBe(403);
    expect((await call('/save', 'POST', { ...dto, eventKey: 'revoked' })).status).toBe(403);
  });
  it('allows cross-account readers, rejects unauthorized comment writes and forged actor fields', async () => {
    const a = await call('/save', 'POST', { eventKey: 'a', expectedText: '合同正文' });
    await f.service.process(a.body.id);
    const list = await call();
    const snapshotId = list.body.items[0].id;
    expect((await call('', 'GET', undefined, 'viewer')).status).toBe(200);
    const dto = { snapshotId, quote: '正文', start: 2, body: '核对' };
    expect((await call('/comments', 'POST', dto, 'viewer')).status).toBe(403);
    const comment = await call('/comments', 'POST', dto);
    expect(comment.status).toBe(201);
    expect(
      (await call('/comments', 'POST', { ...dto, parentId: comment.body.id, body: '回复' })).status,
    ).toBe(201);
    expect((await call('/' + snapshotId + '/comments')).body.items).toHaveLength(2);
    expect(
      (
        await call('/save', 'POST', {
          eventKey: 'forged',
          expectedText: '合同正文',
          actorId: f.other,
        })
      ).status,
    ).toBe(400);
  });
});
