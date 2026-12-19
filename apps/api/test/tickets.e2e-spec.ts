import request from 'supertest';
import { readdir } from 'node:fs/promises';
import { createTestApp, createTestUser, closeTestApp, type TestContext } from './test-app';
import { seedCrm } from '../src/database/seeds/seed-crm';
import { seedFinance } from '../src/database/seeds/seed-finance';
import { RoleEntity } from '../src/database/entities/role.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { RoleDataScopeEntity } from '../src/database/entities/role-data-scope.entity';
import { DepartmentEntity } from '../src/database/entities/department.entity';
import { UserEntity } from '../src/database/entities/user.entity';
import { CustomerEntity } from '../src/crm/entities/customer.entity';
import {
  ServiceTicketEntity as Ticket,
  ServiceTicketRecordEntity as TicketRecord,
  ServiceTicketAttachmentEntity as Attachment,
} from '../src/operations/ticket.entity';
import { OperationLogEntity } from '../src/database/entities/operation-log.entity';
import { TicketService } from '../src/operations/ticket.service';
import { KnowledgeGraphService } from '../src/graph/knowledge-graph.service';
import { GraphService } from '../src/graph/graph.module';
describe('M6 real service tickets, assignment, evidence, privacy, SLA and statistics', () => {
  let c: TestContext;
  const tokens: Record<string, string> = {},
    ids: Record<string, string> = {};
  let customerId: string,
    contactId: string,
    contractId: string,
    ticketId: string,
    fileId: string,
    departmentId: string,
    otherDepartmentId: string;
  const password = 'Ticket-Synthetic-2026!';
  const http = () => request(c.app.getHttpServer());
  const auth = (name = 'owner') => ({ Authorization: 'Bearer ' + tokens[name] });
  const url = (suffix = '') => '/api/v1/service/tickets' + suffix;
  const ticket = async (name = 'owner') =>
    (
      await http()
        .get(url('/' + ticketId))
        .set(auth(name))
        .expect(200)
    ).body.data;
  const create = (name = 'owner', extra: object = {}) =>
    http()
      .post(url())
      .set(auth(name))
      .send({
        name: '虚构客户服务请求',
        description: '验证真实服务受理及处理',
        customerId,
        contactId,
        contractId,
        responseDueAt: new Date(Date.now() + 3600000).toISOString(),
        dueAt: new Date(Date.now() + 86400000).toISOString(),
        ...extra,
      });
  beforeAll(async () => {
    c = await createTestApp();
    await c.rbacSeed.seedDefaults();
    await seedCrm(c.dataSource);
    await seedFinance(c.dataSource);
    await c.app.get(GraphService).execute('MATCH (n:DocCRMEntity) DETACH DELETE n');
    const deps = c.dataSource.getRepository(DepartmentEntity);
    departmentId = (
      await deps.save(
        deps.create({
          name: '工单测试组',
          code: 'TICKET_TEST',
          type: 'DEPARTMENT',
          status: 'ACTIVE',
        }),
      )
    ).id;
    otherDepartmentId = (
      await deps.save(
        deps.create({
          name: '其它测试组',
          code: 'TICKET_OTHER',
          type: 'DEPARTMENT',
          status: 'ACTIVE',
        }),
      )
    ).id;
    for (const name of ['owner', 'other', 'outsider', 'manager', 'admin', 'finance']) {
      const user = await createTestUser(c, name + '@tickets.test', password, '工单测试' + name);
      ids[name] = user.id;
      await c.dataSource.getRepository(UserEntity).update(user.id, {
        primaryDepartmentId: name === 'outsider' ? otherDepartmentId : departmentId,
      });
      const role = await c.dataSource.getRepository(RoleEntity).findOneByOrFail({
        code:
          name === 'admin'
            ? 'SYS_ADMIN'
            : name === 'manager'
              ? 'SALES_MANAGER'
              : name === 'finance'
                ? 'FINANCE'
                : 'SALES',
      });
      await c.dataSource.getRepository(UserRoleEntity).insert({ userId: user.id, roleId: role.id });
      tokens[name] = (
        await http().post('/api/v1/auth/login').send({ email: user.email, password }).expect(200)
      ).body.data.accessToken;
    }
    // An explicit test policy permits parent sharing inside one department. Ticket ownership remains SELF.
    const sales = await c.dataSource.getRepository(RoleEntity).findOneByOrFail({ code: 'SALES' });
    for (const kind of ['customer', 'contact', 'contract'])
      await c.dataSource
        .getRepository(RoleDataScopeEntity)
        .update(
          { roleId: sales.id, resourceCode: kind, action: 'read' },
          { scopeType: 'DEPARTMENT', includeDescendants: false },
        );
    customerId = (
      await http().post('/api/v1/customers').set(auth()).send({ name: '服务虚构客户' }).expect(201)
    ).body.data.id;
    contactId = (
      await http()
        .post('/api/v1/contacts')
        .set(auth())
        .send({ name: '虚构客户联系人', customerId })
        .expect(201)
    ).body.data.id;
    contractId = (
      await http()
        .post('/api/v1/contracts')
        .set(auth())
        .send({
          name: '服务虚构合同',
          customerId,
          amount: '100.00',
          signDate: '2026-01-01',
          archiveReference: 'TICKET-SYNTHETIC',
        })
        .expect(201)
    ).body.data.id;
  });
  afterAll(async () => {
    if (c) {
      await c.app.get(GraphService).execute('MATCH (n:DocCRMEntity) DETACH DELETE n');
      await closeTestApp(c);
    }
  });
  it('creates real linked records and enforces business authorization independently from finance while SYS_ADMIN can read', async () => {
    await http().get(url()).set(auth('admin')).expect(200);
    await create('finance').expect(403);
    const result = await create().expect(201);
    ticketId = result.body.data.id;
    expect(result.body.data.status).toBe('NEW');
    expect(result.body.data.createdBy).toBe(ids.owner);
    await http()
      .get(url('/' + ticketId))
      .set(auth('other'))
      .expect(404);
    await http()
      .get(url('/' + ticketId))
      .set(auth('outsider'))
      .expect(404);
    expect((await http().get(url()).set(auth('other')).expect(200)).body.data.total).toBe(0);
    expect(
      (await http().get(url('/stats')).set(auth('other')).expect(200)).body.data.metrics.total,
    ).toBe('0');
  });
  it('validates associated customer/contact/contract, immutable ownership fields and concurrent editing versions', async () => {
    const second = (
      await http().post('/api/v1/customers').set(auth()).send({ name: '另一虚构客户' }).expect(201)
    ).body.data;
    await create('owner', { customerId: second.id }).expect(400);
    await http()
      .patch(url('/' + ticketId))
      .set(auth())
      .send({ expectedVersion: 1, reason: '禁止改绑主档', customerId: second.id })
      .expect(400);
    await http()
      .patch(url('/' + ticketId))
      .set(auth())
      .send({
        expectedVersion: 1,
        reason: '完善请求优先级',
        priority: 'HIGH',
        description: '补充真实处理说明',
      })
      .expect(200);
    await http()
      .patch(url('/' + ticketId))
      .set(auth())
      .send({ expectedVersion: 1, reason: '旧版本修改', name: '不应覆盖' })
      .expect(409);
    await http()
      .patch(url('/' + ticketId))
      .set(auth())
      .send({ expectedVersion: 2, reason: '无效必填字段', name: null })
      .expect(400);
  });
  it('stores actual private attachments and compensates failed writes without exposing another ticket', async () => {
    const pdf = Buffer.from('%PDF-1.4\nSynthetic evidence only\n%%EOF');
    const uploaded = await http()
      .post(url('/' + ticketId + '/attachments'))
      .set(auth())
      .field('expectedVersion', String((await ticket()).version))
      .field('reason', '登记服务问题附件')
      .attach('file', pdf, 'evidence.pdf')
      .expect(201);
    fileId = uploaded.body.data.id;
    const downloaded = await http()
      .get(url(`/${ticketId}/attachments/${fileId}/download`))
      .set(auth())
      .expect(200);
    expect(downloaded.body).toEqual(pdf);
    expect(downloaded.headers['cache-control']).toBe('no-store');
    await http()
      .get(url(`/${ticketId}/attachments/${fileId}/download`))
      .set(auth('other'))
      .expect(404);
    const filesBefore = await readdir(process.env.TICKET_STORAGE_DIR!);
    await http()
      .post(url('/' + ticketId + '/attachments'))
      .set(auth())
      .field('expectedVersion', '1')
      .field('reason', '过期上传应该补偿')
      .attach('file', pdf, 'stale.pdf')
      .expect(409);
    expect(await readdir(process.env.TICKET_STORAGE_DIR!)).toEqual(filesBefore);
    await http()
      .post(url('/' + ticketId + '/attachments'))
      .set(auth())
      .field('expectedVersion', String((await ticket()).version))
      .field('reason', '禁止伪装可执行内容')
      .attach('file', Buffer.from('<script>alert(1)</script>'), 'fake.png')
      .expect(400);
    expect(await c.dataSource.getRepository(Attachment).count()).toBe(1);
    const extra = (
      await http()
        .post(url('/' + ticketId + '/attachments'))
        .set(auth())
        .field('expectedVersion', String((await ticket()).version))
        .field('reason', '补充后可受控删除')
        .attach('file', Buffer.from('虚构处理记录'), 'removable.txt')
        .expect(201)
    ).body.data;
    await http()
      .delete(url(`/${ticketId}/attachments/${extra.id}`))
      .set(auth())
      .send({ expectedVersion: (await ticket()).version, reason: '移除不再需要的附件' })
      .expect(200);
    await http()
      .get(url(`/${ticketId}/attachments/${extra.id}/download`))
      .set(auth())
      .expect(404);
    expect(
      (
        await http()
          .get(url('/' + ticketId + '/attachments'))
          .set(auth())
          .expect(200)
      ).body.data.items,
    ).toHaveLength(1);
  });
  it('lists only eligible recipients and atomically transfers access and attachments to the new owner', async () => {
    const salesRole = await c.dataSource
      .getRepository(RoleEntity)
      .findOneByOrFail({ code: 'SALES' });
    const scopeRepo = c.dataSource.getRepository(RoleDataScopeEntity);
    await scopeRepo.update(
      { roleId: salesRole.id, resourceCode: 'ticket', action: 'accept' },
      { scopeType: 'TEAM' },
    );
    try {
      const restricted = await http()
        .get(url('/' + ticketId + '/assignees'))
        .set(auth())
        .expect(200);
      expect(restricted.body.data.items.some((row: { id: string }) => row.id === ids.other)).toBe(
        false,
      );
      await http()
        .post(url('/' + ticketId + '/assign'))
        .set(auth())
        .send({
          expectedVersion: (await ticket()).version,
          ownerId: ids.other,
          reason: '接收人受理数据范围不匹配',
        })
        .expect(403);
    } finally {
      await scopeRepo.update(
        { roleId: salesRole.id, resourceCode: 'ticket', action: 'accept' },
        { scopeType: 'SELF' },
      );
    }
    const options = await http()
      .get(url('/' + ticketId + '/assignees'))
      .set(auth())
      .expect(200);
    expect(options.body.data.items.some((row: { id: string }) => row.id === ids.other)).toBe(true);
    expect(options.body.data.items.some((row: { id: string }) => row.id === ids.outsider)).toBe(
      false,
    );
    await http()
      .post(url('/' + ticketId + '/assign'))
      .set(auth())
      .send({
        expectedVersion: (await ticket()).version,
        ownerId: ids.outsider,
        reason: '无权接收人不能分配',
      })
      .expect(404);
    await http()
      .post(url('/' + ticketId + '/assign'))
      .set(auth())
      .send({
        expectedVersion: (await ticket()).version,
        ownerId: ids.other,
        reason: '分配给有权读取资料的同组人员',
      })
      .expect(201);
    await http()
      .get(url('/' + ticketId))
      .set(auth())
      .expect(404);
    await http()
      .get(url(`/${ticketId}/attachments/${fileId}/download`))
      .set(auth('other'))
      .expect(200);
    const notices = await http().get('/api/v1/notifications').set(auth('other')).expect(200);
    expect(
      notices.body.data.items.some((row: { resourceId: string }) => row.resourceId === ticketId),
    ).toBe(true);
  });
  it('requires actual owner acceptance, preserves transfer/acceptance records and rejects stale concurrent actions', async () => {
    await http()
      .post(url('/' + ticketId + '/accept'))
      .set(auth('manager'))
      .send({ expectedVersion: (await ticket('manager')).version, reason: '不能冒充接收人受理' })
      .expect(403);
    await http()
      .post(url('/' + ticketId + '/state'))
      .set(auth('other'))
      .send({
        expectedVersion: (await ticket('other')).version,
        status: 'RESOLVED',
        reason: '未受理不得直接解决',
      })
      .expect(409);
    const version = (await ticket('other')).version;
    const results = await Promise.all(
      [0, 1].map(() =>
        http()
          .post(url('/' + ticketId + '/accept'))
          .set(auth('other'))
          .send({ expectedVersion: version, reason: '当前负责人确认受理' }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const first = (await ticket('other')).firstResponseAt;
    await http()
      .post(url('/' + ticketId + '/assign'))
      .set(auth('manager'))
      .send({
        expectedVersion: (await ticket('manager')).version,
        ownerId: ids.owner,
        reason: '主管转派给另一同组负责人',
      })
      .expect(201);
    expect((await ticket()).acceptedAt).toBeNull();
    await http()
      .post(url('/' + ticketId + '/accept'))
      .set(auth())
      .send({ expectedVersion: (await ticket()).version, reason: '转派后重新确认受理' })
      .expect(201);
    expect((await ticket()).firstResponseAt).toBe(first);
  });
  it('keeps processing records, supports waiting/reopen, and requires explicit close and authentic manual feedback provenance', async () => {
    const act = async (path: string, body: object) =>
      http()
        .post(url('/' + ticketId + path))
        .set(auth())
        .send({ expectedVersion: (await ticket()).version, ...body });
    expect((await act('/records', { reason: '客户确认需要补充运行日志' })).status).toBe(201);
    expect((await act('/state', { status: 'WAITING', reason: '等待客户补充资料' })).status).toBe(
      201,
    );
    expect((await act('/close', { confirmed: true, reason: '不能跳过解决说明' })).status).toBe(409);
    expect(
      (await act('/state', { status: 'RESOLVED', reason: '已定位并完成配置修复' })).status,
    ).toBe(201);
    expect(
      (await act('/state', { status: 'IN_PROGRESS', reason: '客户复测发现问题需继续处理' })).status,
    ).toBe(201);
    expect((await ticket()).resolvedAt).toBeNull();
    expect((await act('/state', { status: 'RESOLVED', reason: '重新核验并确认恢复' })).status).toBe(
      201,
    );
    expect((await act('/close', { confirmed: false, reason: '未确认不能关闭' })).status).toBe(400);
    expect(
      (await act('/close', { confirmed: true, reason: '核对解决记录并确认关闭' })).status,
    ).toBe(201);
    expect((await act('/records', { reason: '关闭后不得修改记录' })).status).toBe(409);
    expect(
      (
        await act('/feedback', {
          confirmed: true,
          rating: 4,
          reference: '客户邮件 SYNTHETIC-001',
          comment: '人工录入的虚构客户意见',
        })
      ).status,
    ).toBe(201);
    expect((await ticket()).feedbackBy).toBe(ids.owner);
    expect(
      (await act('/feedback', { confirmed: true, rating: 5, reference: '不得覆盖已有评价' }))
        .status,
    ).toBe(409);
    const records = (
      await http()
        .get(url('/' + ticketId + '/records?pageSize=100'))
        .set(auth())
        .expect(200)
    ).body.data;
    expect(records.items.some((row: { kind: string }) => row.kind === 'FEEDBACK')).toBe(true);
    expect(new Set(records.items.map((row: { version: number }) => row.version)).size).toBe(
      records.total,
    );
  });
  it('computes authorized full-database metrics and emits idempotent response/resolution deadline reminders', async () => {
    const late = (await create('owner', { name: '时限测试服务请求' }).expect(201)).body.data;
    await c.dataSource.getRepository(Ticket).update(late.id, {
      responseDueAt: new Date(Date.now() - 7200000),
      dueAt: new Date(Date.now() - 3600000),
    });
    expect(await c.app.get(TicketService).scanDeadlines()).toBe(2);
    expect(await c.app.get(TicketService).scanDeadlines()).toBe(0);
    const stats = (await http().get(url('/stats')).set(auth()).expect(200)).body.data.metrics;
    expect(stats.total).toBe('2');
    expect(stats.responseOverdue).toBe('1');
    expect(stats.resolutionOverdue).toBe('1');
    expect(stats.feedbackCount).toBe('1');
    expect(Number(stats.averageRating)).toBe(4);
    const list = await http().get(url('?overdue=resolution')).set(auth()).expect(200);
    expect(list.body.data.items.map((row: { id: string }) => row.id)).toEqual([late.id]);
    await http()
      .delete('/api/v1/customers/' + customerId)
      .set(auth())
      .expect(409);
  });
  it('immediately revokes history, attachment, graph, notifications and aggregate access when a parent leaves scope', async () => {
    await c.app.get(KnowledgeGraphService).pump();
    await http().get(`/api/v1/graph/query?kind=ticket&id=${ticketId}`).set(auth()).expect(200);
    await c.dataSource
      .getRepository(CustomerEntity)
      .update(customerId, { departmentId: otherDepartmentId });
    try {
      await http()
        .get(url('/' + ticketId))
        .set(auth())
        .expect(404);
      await http()
        .get(url('/' + ticketId + '/records'))
        .set(auth())
        .expect(404);
      await http()
        .get(url(`/${ticketId}/attachments/${fileId}/download`))
        .set(auth())
        .expect(404);
      await http().get(`/api/v1/graph/query?kind=ticket&id=${ticketId}`).set(auth()).expect(404);
      expect(
        (await http().get(url('/stats')).set(auth()).expect(200)).body.data.metrics.total,
      ).toBe('0');
      const notices = await http().get('/api/v1/notifications').set(auth()).expect(200);
      expect(
        notices.body.data.items.some(
          (row: { resourceCode: string }) => row.resourceCode === 'ticket',
        ),
      ).toBe(false);
    } finally {
      await c.dataSource.getRepository(CustomerEntity).update(customerId, { departmentId });
    }
    expect(await c.dataSource.getRepository(TicketRecord).count()).toBeGreaterThan(10);
    expect(
      await c.dataSource.getRepository(OperationLogEntity).countBy({ resourceType: 'ticket' }),
    ).toBeGreaterThan(10);
  });
});
