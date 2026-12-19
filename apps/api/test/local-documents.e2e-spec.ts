import request from 'supertest';
import { getQueueToken } from '@nestjs/bull';
import type { Queue } from 'bull';
import { strToU8, zipSync } from 'fflate';
import { createTestApp, closeTestApp, createTestUser, type TestContext } from './test-app';
import { seedCrm } from '../src/database/seeds/seed-crm';
import { LocalDocumentEntity, DocumentChunkEntity } from '../src/documents/local-document.entity';
import { DOCUMENT_QUEUE, LocalDocumentsService } from '../src/documents/local-documents.service';
import { RoleEntity } from '../src/database/entities/role.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { RoleDataScopeEntity } from '../src/database/entities/role-data-scope.entity';
import { RolePermissionEntity } from '../src/database/entities/role-permission.entity';
import { PermissionEntity } from '../src/database/entities/permission.entity';
import { CustomerEntity } from '../src/crm/entities/customer.entity';
import { DepartmentEntity } from '../src/database/entities/department.entity';
import { UserEntity } from '../src/database/entities/user.entity';
import { DataShareEntity } from '../src/database/entities/data-share.entity';

describe('M3 real MySQL / Redis / Bull document chain', () => {
  let context: TestContext;
  let ownerToken: string;
  let otherToken: string;
  let readerToken: string;
  let ownerId: string;
  let otherId: string;
  let customerId: string;
  let documentId: string;
  let queue: Queue;
  const password = 'M3-Synthetic-Password-123!';
  const http = () => request(context.app.getHttpServer());
  const auth = (token = ownerToken) => ({ Authorization: 'Bearer ' + token });
  async function login(email: string) {
    return (await http().post('/api/v1/auth/login').send({ email, password }).expect(200)).body.data
      .accessToken as string;
  }
  function upload(
    name = '合同说明.txt',
    text = Buffer.from('付款周期为三十天。客户预算为人民币十万元。'),
    token = ownerToken,
    previous?: string,
  ) {
    const call = http()
      .post('/api/v1/documents/local')
      .set(auth(token))
      .field('businessType', 'customer')
      .field('businessId', customerId)
      .field('name', '项目合同说明')
      .field('category', 'MEETING_NOTES');
    if (previous) call.field('previousVersionId', previous);
    return call.attach('file', text, name);
  }
  async function waitState(id: string, expected = 'READY') {
    for (let i = 0; i < 100; i++) {
      const row = await context.dataSource
        .getRepository(LocalDocumentEntity)
        .findOneByOrFail({ id });
      if (row.status === expected) return row;
      if (row.status === 'FAILED' && expected !== 'FAILED')
        throw new Error('Unexpected parse failure: ' + row.errorCode);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('Document queue timed out');
  }
  beforeAll(async () => {
    context = await createTestApp();
    queue = context.app.get<Queue>(getQueueToken(DOCUMENT_QUEUE));
    const owner = await createTestUser(context, 'm3-owner@doccrm.test', password);
    const other = await createTestUser(context, 'm3-other@doccrm.test', password);
    const reader = await createTestUser(context, 'm3-reader@doccrm.test', password);
    ownerId = owner.id;
    otherId = other.id;
    await context.rbacSeed.seedDefaults();
    await seedCrm(context.dataSource);
    const sales = await context.dataSource
      .getRepository(RoleEntity)
      .findOneByOrFail({ code: 'SALES' });
    await context.dataSource.getRepository(UserRoleEntity).insert([
      { userId: owner.id, roleId: sales.id },
      { userId: other.id, roleId: sales.id },
    ]);
    const readRole = await context.dataSource
      .getRepository(RoleEntity)
      .save({ code: 'M3_READER', name: '测试只读', status: 'ACTIVE', isSystem: false });
    const permission = await context.dataSource
      .getRepository(PermissionEntity)
      .findOneByOrFail({ code: 'crm:customer:read' });
    await context.dataSource
      .getRepository(RolePermissionEntity)
      .insert({ roleId: readRole.id, permissionId: permission.id });
    await context.dataSource.getRepository(RoleDataScopeEntity).save({
      roleId: readRole.id,
      resourceCode: 'customer',
      action: 'read',
      scopeType: 'ALL',
      includeDescendants: false,
    });
    await context.dataSource
      .getRepository(UserRoleEntity)
      .insert({ userId: reader.id, roleId: readRole.id });
    ownerToken = await login(owner.email);
    otherToken = await login(other.email);
    readerToken = await login(reader.email);
    customerId = (
      await http()
        .post('/api/v1/customers')
        .set(auth())
        .send({ name: 'M3 虚构文档客户', customerType: 'ENTERPRISE', status: 'PROSPECT' })
        .expect(201)
    ).body.data.id as string;
  });
  afterAll(async () => {
    if (context) {
      await queue.resume();
      await closeTestApp(context);
    }
  });

  it('uploads a real TXT file, processes it through Bull and indexes Chinese text in MySQL', async () => {
    const result = await upload().expect(201);
    documentId = result.body.data.id as string;
    expect(result.body.data.sha256).toHaveLength(64);
    const row = await waitState(documentId);
    expect(row.chunkCount).toBe(1);
    const search = await http()
      .get('/api/v1/documents/local/search')
      .set(auth())
      .query({ q: '付款周期' })
      .expect(200);
    expect(search.body.data.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          documentId,
          text: '付款周期为三十天。客户预算为人民币十万元。',
          locator: '第 1–1 行',
        }),
      ]),
    );
    expect(search.body.data.elapsedMs).toBeGreaterThanOrEqual(0);
  });
  it('returns authorized evidence positions, original bytes and private download headers', async () => {
    const chunks = await http()
      .get(`/api/v1/documents/local/${documentId}/chunks`)
      .set(auth())
      .expect(200);
    expect(chunks.body.data.items[0].ordinal).toBe(0);
    const downloaded = await http()
      .get(`/api/v1/documents/local/${documentId}/download`)
      .set(auth())
      .expect(200);
    expect(downloaded.headers['content-disposition']).toContain('attachment;');
    expect(downloaded.headers['cache-control']).toBe('no-store');
    expect(Buffer.from(downloaded.body as Buffer).toString('utf8')).toContain('付款周期为三十天');
  });
  it('filters permissions before totals/pagination and rejects direct evidence and download access', async () => {
    const list = await http().get('/api/v1/documents/local').set(auth(otherToken)).expect(200);
    expect(list.body.data.total).toBe(0);
    const search = await http()
      .get('/api/v1/documents/local/search')
      .set(auth(otherToken))
      .query({ q: '付款周期', pageSize: 1 })
      .expect(200);
    expect(search.body.data.total).toBe(0);
    expect(search.body.data.items).toEqual([]);
    for (const suffix of ['', '/chunks', '/download'])
      await http()
        .get(`/api/v1/documents/local/${documentId}${suffix}`)
        .set(auth(otherToken))
        .expect(404);
    await upload('unauthorized.txt', Buffer.from('越权上传'), otherToken).expect(404);
  });
  it('allows read-only roles to read but enforces writes on the backend', async () => {
    await http()
      .get(`/api/v1/documents/local/${documentId}/chunks`)
      .set(auth(readerToken))
      .expect(200);
    await upload('readonly.txt', Buffer.from('只读角色不能写入'), readerToken).expect(403);
    await http()
      .post(`/api/v1/documents/local/${documentId}/reindex`)
      .set(auth(readerToken))
      .expect(403);
    await http().delete(`/api/v1/documents/local/${documentId}`).set(auth(readerToken)).expect(403);
  });
  it('rejects unsupported files, binary text and client-supplied scope fields', async () => {
    await upload('invalid.pdf', Buffer.from('%PDF-1.7')).expect(400);
    await upload('invalid.txt', Buffer.from([0, 0, 0])).expect(400);
    await http().get('/api/v1/documents/local').set(auth()).query({ ownerId }).expect(400);
    await http().get('/api/v1/documents/local/search').set(auth()).query({ q: '付' }).expect(400);
  });
  it('parses real DOCX and XLSX packages with paragraph/cell evidence', async () => {
    const docx = await upload(
      'proposal.docx',
      Buffer.from(
        zipSync({
          'word/document.xml': strToU8(
            '<document><p><r><t>交付计划待确认。</t></r></p></document>',
          ),
        }),
      ),
    ).expect(201);
    const xlsx = await upload(
      'receivables.xlsx',
      Buffer.from(
        zipSync({
          'xl/worksheets/sheet1.xml': strToU8(
            '<worksheet><row><c r="A1" t="inlineStr"><is><t>应收账款</t></is></c></row></worksheet>',
          ),
        }),
      ),
    ).expect(201);
    await waitState(docx.body.data.id as string);
    await waitState(xlsx.body.data.id as string);
    const evidence = await http()
      .get('/api/v1/documents/local/search')
      .set(auth())
      .query({ q: '应收账款' })
      .expect(200);
    expect(evidence.body.data.items[0].locator).toBe('sheet1.xml · A1');
  });
  it('keeps immutable previous versions and rejects duplicate version branches', async () => {
    const result = await upload(
      'revision.txt',
      Buffer.from('付款周期更新为六十天。'),
      ownerToken,
      documentId,
    ).expect(201);
    expect(result.body.data.version).toBe(2);
    expect(result.body.data.previousVersionId).toBe(documentId);
    await waitState(result.body.data.id as string);
    const currentEvidence = await http()
      .get('/api/v1/documents/local/search')
      .set(auth())
      .query({ q: '付款周期' })
      .expect(200);
    expect(currentEvidence.body.data.items).toHaveLength(1);
    expect(currentEvidence.body.data.items[0].version).toBe(2);
    expect(currentEvidence.body.data.items[0].text).toContain('六十天');
    await upload('branch.txt', Buffer.from('并发版本'), ownerToken, documentId).expect(409);
    const original = await http()
      .get(`/api/v1/documents/local/${documentId}/chunks`)
      .set(auth())
      .expect(200);
    expect(original.body.data.items[0].text).toContain('三十天');
  });
  it('enforces department boundaries for library, search totals and raw evidence', async () => {
    const departments = await context.dataSource.getRepository(DepartmentEntity).save([
      { name: '测试甲部门', code: 'M3_DEPT_A', type: 'DEPARTMENT', status: 'ACTIVE' },
      { name: '测试乙部门', code: 'M3_DEPT_B', type: 'DEPARTMENT', status: 'ACTIVE' },
    ]);
    const manager = await context.dataSource
      .getRepository(RoleEntity)
      .findOneByOrFail({ code: 'SALES_MANAGER' });
    const tokens: string[] = [];
    for (const [index, department] of departments.entries()) {
      const user = await createTestUser(context, `m3-manager-${index}@doccrm.test`, password);
      await context.dataSource
        .getRepository(UserEntity)
        .update(user.id, { primaryDepartmentId: department.id });
      await context.dataSource
        .getRepository(UserRoleEntity)
        .insert({ userId: user.id, roleId: manager.id });
      tokens.push(await login(user.email));
    }
    await context.dataSource
      .getRepository(CustomerEntity)
      .update(customerId, { departmentId: departments[0].id });
    try {
      const allowed = await http()
        .get('/api/v1/documents/local/search')
        .set(auth(tokens[0]))
        .query({ q: '付款周期' })
        .expect(200);
      expect(allowed.body.data.total).toBeGreaterThan(0);
      const denied = await http()
        .get('/api/v1/documents/local/search')
        .set(auth(tokens[1]))
        .query({ q: '付款周期' })
        .expect(200);
      expect(denied.body.data.total).toBe(0);
      const list = await http().get('/api/v1/documents/local').set(auth(tokens[1])).expect(200);
      expect(list.body.data.total).toBe(0);
      await http()
        .get(`/api/v1/documents/local/${documentId}/chunks`)
        .set(auth(tokens[1]))
        .expect(404);
    } finally {
      await context.dataSource
        .getRepository(CustomerEntity)
        .update(customerId, { departmentId: null });
    }
  });
  it('updates document metadata with concurrency checks and rejects null or scope changes', async () => {
    const current = await http()
      .get(`/api/v1/documents/local/${documentId}`)
      .set(auth())
      .expect(200);
    const updated = await http()
      .patch(`/api/v1/documents/local/${documentId}`)
      .set(auth())
      .send({
        expectedUpdatedAt: current.body.data.updatedAt,
        name: '更新后的资料名称',
        category: 'TECHNICAL_SOLUTION',
      })
      .expect(200);
    expect(updated.body.data.name).toBe('更新后的资料名称');
    await http()
      .patch(`/api/v1/documents/local/${documentId}`)
      .set(auth())
      .send({ expectedUpdatedAt: '2000-01-01T00:00:00.000Z', name: '过期修改' })
      .expect(409);
    await http()
      .patch(`/api/v1/documents/local/${documentId}`)
      .set(auth())
      .send({ expectedUpdatedAt: updated.body.data.updatedAt, name: null })
      .expect(400);
    await http()
      .patch(`/api/v1/documents/local/${documentId}`)
      .set(auth())
      .send({ expectedUpdatedAt: updated.body.data.updatedAt, businessId: customerId })
      .expect(400);
    await http()
      .patch(`/api/v1/documents/local/${documentId}`)
      .set(auth(readerToken))
      .send({ expectedUpdatedAt: updated.body.data.updatedAt, name: '越权修改' })
      .expect(403);
  });
  it('records parse failure, safe error code and retries without manufacturing evidence', async () => {
    const result = await upload(
      'empty.docx',
      Buffer.from(zipSync({ 'word/document.xml': strToU8('<document/>') })),
    ).expect(201);
    const id = result.body.data.id as string;
    const row = await waitState(id, 'FAILED');
    expect(row.errorCode).toBe('NO_TEXT');
    await http().get(`/api/v1/documents/local/${id}/chunks`).set(auth()).expect(409);
    // Exhaust automatic attempts so a manual generation supersedes the retained failed job.
    const job = await queue.getJob(id + '-1');
    if (job) await job.discard();
    const retried = await http()
      .post(`/api/v1/documents/local/${id}/reindex`)
      .set(auth())
      .expect(201);
    expect(retried.body.data.generation).toBe(2);
    await waitState(id, 'FAILED');
  });
  it('rebuilds atomically without duplicate fragments', async () => {
    await http().post(`/api/v1/documents/local/${documentId}/reindex`).set(auth()).expect(201);
    await waitState(documentId);
    expect(
      await context.dataSource.getRepository(DocumentChunkEntity).countBy({ documentId }),
    ).toBe(1);
  });
  it('recovers a lost Redis enqueue from durable pending state', async () => {
    await queue.pause();
    try {
      const result = await upload('recovery.txt', Buffer.from('故障恢复后继续检索')).expect(201);
      const id = result.body.data.id as string;
      const job = await queue.getJob(id + '-1');
      expect(job).toBeTruthy();
      await job!.remove();
      await context.app.get(LocalDocumentsService).recover();
      expect(await queue.getJob(id + '-1')).toBeTruthy();
      await queue.resume();
      await waitState(id);
    } finally {
      await queue.resume();
    }
  });
  it('rechecks current business ownership rather than trusting document creator or stale scope', async () => {
    await context.dataSource.getRepository(CustomerEntity).update(customerId, { ownerId: otherId });
    try {
      const search = await http()
        .get('/api/v1/documents/local/search')
        .set(auth())
        .query({ q: '付款周期' })
        .expect(200);
      expect(search.body.data.total).toBe(0);
      await http().get(`/api/v1/documents/local/${documentId}/download`).set(auth()).expect(404);
    } finally {
      await context.dataSource.getRepository(CustomerEntity).update(customerId, { ownerId });
    }
  });
  it('opens documents of a shared business record for reading only and closes them after revocation', async () => {
    await http()
      .get(`/api/v1/documents/local/${documentId}/download`)
      .set(auth(otherToken))
      .expect(404);
    const shareId = (
      await http()
        .post('/api/v1/customers/' + customerId + '/shares')
        .set(auth())
        .send({ userId: otherId, action: 'read' })
        .expect(201)
    ).body.data.id as string;
    expect(
      (await http().get('/api/v1/documents/local').set(auth(otherToken)).expect(200)).body.data
        .total,
    ).toBeGreaterThan(0);
    await http()
      .get(`/api/v1/documents/local/${documentId}`)
      .set(auth(otherToken))
      .expect(200);
    await http()
      .get(`/api/v1/documents/local/${documentId}/chunks`)
      .set(auth(otherToken))
      .expect(200);
    const downloaded = await http()
      .get(`/api/v1/documents/local/${documentId}/download`)
      .set(auth(otherToken))
      .expect(200);
    expect(Buffer.from(downloaded.body as Buffer).toString('utf8')).toContain('付款周期为三十天');
    expect(
      (
        await http()
          .get('/api/v1/documents/local/search')
          .set(auth(otherToken))
          .query({ q: '付款周期' })
          .expect(200)
      ).body.data.total,
    ).toBeGreaterThan(0);
    await upload('shared-read-only.txt', Buffer.from('共享只能查看'), otherToken).expect(403);
    await http()
      .delete(`/api/v1/documents/local/${documentId}`)
      .set(auth(otherToken))
      .expect(403);
    await http()
      .delete('/api/v1/customers/' + customerId + '/shares/' + shareId)
      .set(auth())
      .expect(200);
    expect(
      await context.dataSource.getRepository(DataShareEntity).countBy({
        resourceCode: 'customer',
        resourceId: customerId,
        granteeId: otherId,
      }),
    ).toBe(0);
    for (const suffix of ['', '/chunks', '/download'])
      await http()
        .get(`/api/v1/documents/local/${documentId}${suffix}`)
        .set(auth(otherToken))
        .expect(404);
    expect(
      (await http().get('/api/v1/documents/local').set(auth(otherToken)).expect(200)).body.data
        .total,
    ).toBe(0);
    expect(
      (
        await http()
          .get('/api/v1/documents/local/search')
          .set(auth(otherToken))
          .query({ q: '付款周期' })
          .expect(200)
      ).body.data.total,
    ).toBe(0);
  });
  it('removes indexes immediately and prevents delayed jobs from restoring deleted documents', async () => {
    const oldGeneration = (
      await context.dataSource
        .getRepository(LocalDocumentEntity)
        .findOneByOrFail({ id: documentId })
    ).generation;
    await http().delete(`/api/v1/documents/local/${documentId}`).set(auth()).expect(200);
    expect(
      await context.dataSource.getRepository(DocumentChunkEntity).countBy({ documentId }),
    ).toBe(0);
    await context.app.get(LocalDocumentsService).process(documentId, oldGeneration);
    await http().get(`/api/v1/documents/local/${documentId}/chunks`).set(auth()).expect(404);
    expect(
      (
        await context.dataSource
          .getRepository(LocalDocumentEntity)
          .findOneByOrFail({ id: documentId })
      ).status,
    ).toBe('DELETED');
  });
});
