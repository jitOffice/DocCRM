/** Real CRM HTTP, MySQL, Redis, Bull, RBAC and migrations. Only vendor transport is a double. */
import request from 'supertest';
import { BadGatewayException } from '@nestjs/common';
import { zipSync, strToU8 } from 'fflate';
import { onlineDocumentsFixture } from './helpers/online-documents.fixture';
import { closeTestApp } from './test-app';
import { LocalDocumentsService } from '../src/documents/local-documents.service';
import { BusinessDocumentBindingSourceEntity } from '../src/documents/business-document-binding-source.entity';
import { JitwordSessionService } from '../src/jitword/jitword-session.service';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { OpportunityEntity } from '../src/crm/entities/opportunity.entity';
import type { AuthorizedDocumentGrant } from '../src/jitword/jitword.client';
const docx = (text: string) =>
  Buffer.from(
    zipSync({
      '[Content_Types].xml': strToU8(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
      ),
      'word/document.xml': strToU8(
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>' +
          text +
          '</w:t></w:r></w:p></w:body></w:document>',
      ),
    }),
  );
describe('online document lifecycle, real database / vendor double', () => {
  let f: Awaited<ReturnType<typeof onlineDocumentsFixture>>;
  let counter = 0;
  let remoteCreates = 0;
  let unavailable = false;
  let exported = docx('DocCRM 客户需求调研说明');
  const grants: AuthorizedDocumentGrant[] = [];
  const vendor = {
    canRevokeSessions: () => true,
    status: () => ({ ticketIssuanceEnabled: true, status: 'READY_FOR_LIVE_TEST', pending: [] }),
    createDocument: async () => {
      if (unavailable) throw new BadGatewayException('在线文档服务暂时不可用，请稍后重试。');
      remoteCreates++;
      return { docId: 'remote-' + ++counter };
    },
    issueTicket: async (grant: AuthorizedDocumentGrant) => {
      grants.push(grant);
      return {
        ticket: 'ticket-' + ++counter,
        jti: 'jti-' + counter,
        expiresIn: 300,
        sessionExpiresAt: new Date(Date.now() + 900000).toISOString(),
      };
    },
    revokeSession: async () => undefined,
    exportDocx: async () => exported,
  };
  const http = () => request(f.context.app.getHttpServer());
  const auth = (index = 0) => ({
    Authorization: 'Bearer ' + f.tokens[index],
    Origin: 'http://127.0.0.1:5173',
  });
  const workspace = () =>
    http()
      .get('/api/v1/documents/bindings/workspace')
      .query({ businessType: 'customer', businessId: f.customerId })
      .set(auth());
  let localId: string, bindingId: string, sourceId: string, attempt: string;
  async function upload(name = '测试.docx') {
    const r = await http()
      .post('/api/v1/documents/local')
      .set(auth())
      .field('businessType', 'customer')
      .field('businessId', f.customerId)
      .field('name', name)
      .field('category', 'CUSTOMER_INTERVIEW')
      .attach('file', exported, name)
      .expect(201);
    await f.context.app.get(LocalDocumentsService).process(r.body.data.id, 1);
    return r.body.data.id as string;
  }
  const source = (id: string) =>
    http()
      .post('/api/v1/documents/bindings/from-local-document')
      .set(auth())
      .send({ localDocumentId: id, mode: 'NEW' });
  const session = (index = 0, importAttemptId?: string) =>
    http()
      .post('/api/v1/documents/bindings/' + bindingId + '/session')
      .set(auth(index))
      .send(importAttemptId ? { importAttemptId } : {});
  beforeAll(async () => {
    f = await onlineDocumentsFixture(vendor as never);
  });
  afterAll(async () => {
    if (f) await closeTestApp(f.context);
  });
  it('persists the uploader, immutable attachment, stable binding and uninitialized state', async () => {
    localId = await upload();
    const r = await source(localId).expect(201);
    bindingId = r.body.data.binding.id;
    sourceId = r.body.data.source.id;
    expect(r.body.data.binding.createdBy).toBe(f.users[0].id);
    expect((await source(localId).expect(201)).body.data.binding.docId).toBe(
      r.body.data.binding.docId,
    );
    expect((await workspace().expect(200)).body.data.items[0].onlineState).toBe('UPLOADED');
    await session().expect(409);
    await session(1).expect(409);
  });
  it('claims one initialization lease and refuses viewers, concurrent importers and forged attempts', async () => {
    const url = '/api/v1/documents/bindings/' + bindingId + '/source/' + sourceId + '/start';
    await http().post(url).set(auth(1)).expect(403);
    const results = await Promise.all([http().post(url).set(auth()), http().post(url).set(auth())]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    attempt = results.find((r) => r.status === 201)!.body.data.importAttemptId;
    await session(0, '00000000-0000-4000-8000-000000000000').expect(409);
    expect((await session(0, attempt).expect(200)).body.data.permission).toBe('EDIT');
  });
  it('does not declare READY until persisted provider content matches the original DOCX', async () => {
    const original = exported;
    exported = docx('wrong content');
    const url = '/api/v1/documents/bindings/' + bindingId + '/source/' + sourceId + '/complete';
    await http().post(url).set(auth()).send({ importAttemptId: attempt }).expect(409);
    expect((await workspace()).body.data.items[0].onlineState).toBe('IMPORTING');
    exported = original;
    await http().post(url).set(auth()).send({ importAttemptId: attempt }).expect(200);
    await http().post(url).set(auth()).send({ importAttemptId: attempt }).expect(200);
    expect((await workspace()).body.data.items[0].onlineState).toBe('READY');
  });
  it('grants the uploader EDIT, a plain viewer READ, and another authorized editor EDIT on the same document', async () => {
    const opened = [];
    for (let i = 0; i < 3; i++) opened.push((await session(i).expect(200)).body.data);
    expect(opened.map((r) => r.permission)).toEqual(['EDIT', 'READ', 'EDIT']);
    expect(new Set(opened.map((r) => r.ticket)).size).toBe(3);
    expect(new Set(grants.slice(-3).map((g) => g.docId)).size).toBe(1);
    expect(grants.slice(-3).map((g) => g.actorId)).toEqual(f.users.map((u) => u.id));
  });
  it('reopens and refreshes without creating another remote document or reusing a ticket', async () => {
    const before = (await workspace()).body.data.items[0].binding.docId;
    const one = (await session().expect(200)).body.data;
    const two = (await session().expect(200)).body.data;
    expect(one.ticket).not.toBe(two.ticket);
    expect((await source(localId)).body.data.binding.docId).toBe(before);
  });
  it('lists three independent attachments and each binding remains stable', async () => {
    for (const name of ['客户解决方案.docx', '商务报价方案.docx']) {
      const id = await upload(name);
      await source(id).expect(201);
    }
    const items = (await workspace().expect(200)).body.data.items;
    expect(items).toHaveLength(3);
    expect(new Set(items.map((r: any) => r.binding.docId)).size).toBe(3);
  });
  it('serializes first opens by two authorized users into one attachment mapping', async () => {
    const id = await upload('首次并发打开.docx');
    const before = remoteCreates;
    const opened = await Promise.all(
      [0, 2].map((index) =>
        http()
          .post('/api/v1/documents/bindings/from-local-document')
          .set(auth(index))
          .send({ localDocumentId: id, mode: 'NEW' })
          .expect(201),
      ),
    );
    expect(new Set(opened.map((result) => result.body.data.binding.docId)).size).toBe(1);
    expect(new Set(opened.map((result) => result.body.data.source.id)).size).toBe(1);
    expect(remoteCreates - before).toBe(1);
    const sources = await f.context.dataSource
      .getRepository(BusinessDocumentBindingSourceEntity)
      .find({ where: { localDocumentVersionId: id } });
    expect(sources).toHaveLength(1);
  });
  it('returns the actionable vendor error through the real exception filter', async () => {
    const id = await upload('服务不可用测试.docx');
    unavailable = true;
    const r = await source(id).expect(502);
    expect(r.body.message).toBe('在线文档服务暂时不可用，请稍后重试。');
    unavailable = false;
  });
  it('honors terminal business status even for the uploader', async () => {
    const opportunity = await http()
      .post('/api/v1/opportunities')
      .set(auth())
      .send({ name: '终态测试', customerId: f.customerId })
      .expect(201);
    const id = opportunity.body.data.id;
    const r = await http()
      .post('/api/v1/documents/bindings')
      .set(auth())
      .send({
        businessType: 'opportunity',
        businessId: id,
        docId: 'terminal-doc',
        name: '终态',
        category: 'OTHER',
      })
      .expect(201);
    await f.context.dataSource.getRepository(OpportunityEntity).update(id, { stage: 'WON' });
    const opened = await http()
      .post('/api/v1/documents/bindings/' + r.body.data.id + '/session')
      .set(auth())
      .send({})
      .expect(200);
    expect(opened.body.data.permission).toBe('READ');
  });
  it('revokes uploader update access and issues only a fresh READ session', async () => {
    await f.context.dataSource.getRepository(UserRoleEntity).delete({ userId: f.users[0].id });
    await f.context.dataSource
      .getRepository(UserRoleEntity)
      .insert({ userId: f.users[0].id, roleId: f.roles[0].id });
    const sessions = f.context.app.get(JitwordSessionService);
    await sessions.revokeForUser(f.users[0].id, 'TEST_UPDATE_REVOKED');
    for (let i = 0; i < 40; i++) {
      const r = await session();
      if (r.status === 200) {
        expect(r.body.data.permission).toBe('READ');
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw Error('Pending revocation did not drain');
  });
  it('does not let an uploader restart initialization after losing CRM update permission', async () => {
    await http()
      .post('/api/v1/documents/bindings/' + bindingId + '/source/' + sourceId + '/start')
      .set(auth())
      .expect(403);
    const rows = await f.context.dataSource
      .getRepository(BusinessDocumentBindingSourceEntity)
      .find();
    expect(rows.find((r) => r.id === sourceId)?.status).toBe('IMPORTED');
  });
});
