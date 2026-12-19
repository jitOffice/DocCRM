import { In } from 'typeorm';
import request from 'supertest';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../src/redis/redis.module';
import { createTestApp, closeTestApp, createTestUser, type TestContext } from './test-app';
import { seedCrm } from '../src/database/seeds/seed-crm';
import { RoleEntity } from '../src/database/entities/role.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { LocalDocumentEntity } from '../src/documents/local-document.entity';
import { strToU8, zipSync } from 'fflate';

describe('Attachment Preview real API / MySQL / Redis (no business or SDK mocks)', () => {
  let ctx: TestContext, owner: string, other: string, customer: string, secondCustomer: string;
  let id: string,
    secondId: string,
    versionId: string,
    original: Buffer,
    token: string,
    redis: Redis;
  let ownerId: string;
  const password = 'Preview-Test-Real-123!';
  const http = () => request(ctx.app.getHttpServer());
  const auth = (t = owner) => ({ Authorization: 'Bearer ' + t });
  const scope = (businessId = customer, version = 1) => ({
    businessType: 'customer',
    businessId,
    version,
  });
  const grant = (fileId = id, body = scope(), t = owner) =>
    http()
      .post('/api/v1/documents/local/' + fileId + '/preview-authorization')
      .set(auth(t))
      .send(body);
  const file = (fileId = id, ticket = token, t = owner) =>
    http()
      .get('/api/v1/documents/local/' + fileId + '/preview')
      .set(auth(t))
      .set('X-Document-Preview-Token', ticket);
  const upload = (bytes: Buffer, name: string, parent?: string, businessId = customer) => {
    const call = http()
      .post('/api/v1/documents/local')
      .set(auth())
      .field('businessType', 'customer')
      .field('businessId', businessId)
      .field('name', name)
      .field('category', 'OTHER');
    if (parent) call.field('previousVersionId', parent);
    return call.attach('file', bytes, name);
  };
  beforeAll(async () => {
    ctx = await createTestApp({ realEmailVerification: true });
    redis = ctx.app.get<Redis>(REDIS_CLIENT);
    await ctx.rbacSeed.seedDefaults();
    await seedCrm(ctx.dataSource);
    const role = await ctx.dataSource.getRepository(RoleEntity).findOneByOrFail({ code: 'SALES' });
    for (const email of ['preview-owner@doccrm.test', 'preview-outsider@doccrm.test']) {
      const user = await createTestUser(ctx, email, password);
      await ctx.dataSource
        .getRepository(UserRoleEntity)
        .insert({ userId: user.id, roleId: role.id });
      const response = await http()
        .post('/api/v1/auth/login')
        .send({ email, password })
        .expect(200);
      if (!owner) {
        owner = response.body.data.accessToken;
        ownerId = user.id;
      } else other = response.body.data.accessToken;
    }
    for (let i = 0; i < 2; i++) {
      const response = await http()
        .post('/api/v1/customers')
        .set(auth())
        .send({ name: '预览集成测试客户' + i, customerType: 'ENTERPRISE', status: 'PROSPECT' })
        .expect(201);
      if (!i) customer = response.body.data.id;
      else secondCustomer = response.body.data.id;
    }
    original = await readFile(resolve(__dirname, 'fixtures/jitword-sample.docx'));
    id = (await upload(original, 'preview.docx').expect(201)).body.data.id;
    secondId = (await upload(original, 'other.docx', undefined, secondCustomer).expect(201)).body
      .data.id;
  });
  afterAll(async () => {
    if (ctx) await closeTestApp(ctx);
  });

  it('requires a logged-in user for both authorization and file bytes', async () => {
    await http()
      .post('/api/v1/documents/local/' + id + '/preview-authorization')
      .send(scope())
      .expect(401);
    await http()
      .get('/api/v1/documents/local/' + id + '/preview')
      .expect(401);
  });
  it('issues a 120-second private grant with safe real metadata', async () => {
    const response = await grant().expect(201);
    token = response.body.data.token;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Date.parse(response.body.data.expiresAt) - Date.now()).toBeLessThanOrEqual(120000);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.body.data.document).toMatchObject({
      id,
      version: 1,
      extension: 'docx',
      byteSize: original.length,
    });
    expect(JSON.stringify(response.body)).not.toMatch(/storage|filePath|clientSecret|D:\\/i);
  });
  it('serves exactly the verified DOCX bytes using a header grant', async () => {
    const response = await file().expect(200);
    expect(Buffer.from(response.body)).toEqual(original);
    expect(response.headers['content-type']).toContain('application/octet-stream');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['cache-control']).toBe('private, no-store');
  });
  it('preserves the original download endpoint and bytes independently', async () => {
    const response = await http()
      .get('/api/v1/documents/local/' + id + '/download')
      .set(auth())
      .expect(200);
    expect(Buffer.from(response.body)).toEqual(original);
    expect(response.headers['content-disposition']).toContain('attachment;');
    await file().expect(200);
  });
  it('rejects missing, forged and expired grants', async () => {
    await http()
      .get('/api/v1/documents/local/' + id + '/preview')
      .set(auth())
      .expect(410);
    await file(id, 'x'.repeat(43)).expect(410);
    const temporary = (await grant().expect(201)).body.data.token;
    const key = 'doccrm:attachment-preview:' + createHash('sha256').update(temporary).digest('hex');
    await redis.pexpire(key, 1);
    await new Promise((r) => setTimeout(r, 20));
    await file(id, temporary).expect(410);
  });
  it('blocks another customer ID even when both customers are readable', async () => {
    await grant(secondId).expect(404);
    await file(secondId).expect(403);
    const own = (await grant(secondId, scope(secondCustomer)).expect(201)).body.data.token;
    await file(secondId, own).expect(200);
  });
  it('blocks unauthorized users and transferring a grant between users', async () => {
    await grant(id, scope(), other).expect(404);
    await file(id, token, other).expect(403);
    await http()
      .get('/api/v1/documents/local/' + id + '/download')
      .set(auth(other))
      .expect(404);
  });
  it('rejects unknown files, arbitrary local paths and stale versions', async () => {
    await grant(randomUUID()).expect(404);
    await grant(id, scope(customer, 2)).expect(409);
    await grant(id, { ...scope(), filePath: 'D:/private.docx' } as ReturnType<typeof scope>).expect(
      400,
    );
  });
  it('previews each historical UUID without resolving to the latest version', async () => {
    const revised = Buffer.from(
      zipSync({
        '[Content_Types].xml': strToU8(
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
        ),
        '_rels/.rels': strToU8(
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>',
        ),
        'word/document.xml': strToU8(
          '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Version two exact content</w:t></w:r></w:p></w:body></w:document>',
        ),
      }),
    );
    const response = await upload(revised, 'revision.docx', id).expect(201);
    versionId = response.body.data.id;
    expect(response.body.data.version).toBe(2);
    const v2 = (await grant(versionId, scope(customer, 2)).expect(201)).body.data.token;
    expect(Buffer.from((await file(versionId, v2).expect(200)).body)).toEqual(revised);
    expect(Buffer.from((await file().expect(200)).body)).toEqual(original);
  });
  it('supports an actual TXT upload and rejects legacy DOC truthfully', async () => {
    const text = (await upload(Buffer.from('实际预览测试正文'), 'notes.txt').expect(201)).body.data
      .id;
    await grant(text).expect(201);
    const legacyBytes = await readFile(resolve(__dirname, 'fixtures/sample.doc'));
    const legacy = (await upload(legacyBytes, 'legacy.doc').expect(201)).body.data.id;
    const response = await grant(legacy).expect(415);
    expect(response.body.message).toContain('旧版 Office');
    await http()
      .get('/api/v1/documents/local/' + legacy + '/download')
      .set(auth())
      .expect(200);
  });
  it('never modifies original bytes, metadata or creates attachment/online versions', async () => {
    // Wait for unrelated index queue processing to settle before comparing metadata.
    for (let i = 0; i < 100; i++) {
      const rows = await ctx.dataSource.getRepository(LocalDocumentEntity).find();
      if (rows.every((r) => !['PENDING', 'PROCESSING'].includes(r.status))) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const before = await ctx.dataSource
      .getRepository(LocalDocumentEntity)
      .find({ where: { id: In([id, versionId, secondId]) }, order: { id: 'ASC' } });
    const attachmentCount = await ctx.dataSource.getRepository(LocalDocumentEntity).count();
    const snapshots = await ctx.dataSource.query('SELECT COUNT(*) AS n FROM crm_document_snapshot');
    const bindingCount = await ctx.dataSource.query(
      'SELECT COUNT(*) AS n FROM biz_document_binding',
    );
    await grant().expect(201);
    await file().expect(200);
    await grant(versionId, scope(customer, 2)).expect(201);
    expect(
      await ctx.dataSource
        .getRepository(LocalDocumentEntity)
        .find({ where: { id: In([id, versionId, secondId]) }, order: { id: 'ASC' } }),
    ).toEqual(before);
    expect(await ctx.dataSource.getRepository(LocalDocumentEntity).count()).toBe(attachmentCount);
    expect(await ctx.dataSource.query('SELECT COUNT(*) AS n FROM crm_document_snapshot')).toEqual(
      snapshots,
    );
    expect(await ctx.dataSource.query('SELECT COUNT(*) AS n FROM biz_document_binding')).toEqual(
      bindingCount,
    );
    expect(Buffer.from((await file().expect(200)).body)).toEqual(original);
  });
  it('reports a physically missing file and an integrity failure without leaking paths', async () => {
    const response = await upload(Buffer.from('临时文件不可用测试'), 'missing.txt').expect(201);
    const missingId = response.body.data.id as string;
    const ticket = (await grant(missingId).expect(201)).body.data.token as string;
    const filePath = resolve(process.env.DOCUMENT_STORAGE_DIR!, missingId + '.bin');
    await writeFile(filePath, Buffer.from('文件被修改'));
    const corrupt = await file(missingId, ticket).expect(409);
    expect(corrupt.body.message).not.toMatch(/\.bin|[A-Z]:/i);
    await unlink(filePath);
    const missing = await file(missingId, ticket).expect(404);
    expect(missing.body.message).toContain('文件不可用');
    expect(missing.body.message).not.toContain(filePath);
  });

  it('rechecks current business permission after a grant has been issued', async () => {
    await ctx.dataSource.getRepository(UserRoleEntity).delete({ userId: ownerId });
    await file().expect(404);
    await grant().expect(404);
  });
});
