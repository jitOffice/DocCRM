import request from 'supertest';
import { getQueueToken } from '@nestjs/bull';
import type { Queue } from 'bull';
import { randomUUID } from 'node:crypto';
import { In, IsNull } from 'typeorm';
import { createTestApp, closeTestApp, createTestUser, type TestContext } from './test-app';
import { seedCrm } from '../src/database/seeds/seed-crm';
import { seedFinance } from '../src/database/seeds/seed-finance';
import { RoleEntity } from '../src/database/entities/role.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { NotificationEntity } from '../src/notifications/notification.entity';
import { NotificationsService } from '../src/notifications/notifications.service';
describe('Notifications / MySQL, Bull and current authorization', () => {
  let c: TestContext,
    sales: string,
    other: string,
    admin: string,
    salesId: string,
    otherId: string,
    taskId: string,
    noticeId: string;
  const password = 'Notify-Test-Only-2026!';
  const api = (token: string) => ({
    get: (p: string) =>
      request(c.app.getHttpServer())
        .get('/api/v1/' + p)
        .auth(token, { type: 'bearer' }),
    post: (p: string, b: object) =>
      request(c.app.getHttpServer())
        .post('/api/v1/' + p)
        .auth(token, { type: 'bearer' })
        .send(b),
  });
  beforeAll(async () => {
    c = await createTestApp();
    await c.rbacSeed.seedDefaults();
    await seedCrm(c.dataSource);
    await seedFinance(c.dataSource);
    const tokens: Record<string, string> = {};
    for (const [name, code] of [
      ['sales', 'SALES'],
      ['other', 'SALES'],
      ['admin', 'SYS_ADMIN'],
    ]) {
      const user = await createTestUser(c, name + '@notify.test', password);
      if (name === 'sales') salesId = user.id;
      if (name === 'other') otherId = user.id;
      const role = await c.dataSource.getRepository(RoleEntity).findOneByOrFail({ code });
      await c.dataSource.getRepository(UserRoleEntity).insert({ userId: user.id, roleId: role.id });
      tokens[name] = (
        await request(c.app.getHttpServer())
          .post('/api/v1/auth/login')
          .send({ email: name + '@notify.test', password })
          .expect(200)
      ).body.data.accessToken;
    }
    sales = tokens.sales;
    other = tokens.other;
    admin = tokens.admin;
  }, 90000);
  afterAll(async () => {
    if (c) await closeTestApp(c);
  });
  it('requires login and starts with no foreign messages', async () => {
    await request(c.app.getHttpServer()).get('/api/v1/notifications').expect(401);
    expect((await api(sales).get('notifications').expect(200)).body.data.total).toBe(0);
  });
  it('uses a real Bull job to persist due reminders once', async () => {
    const customer = (
      await api(sales).post('customers', { name: '通知测试客户', status: 'PROSPECT' }).expect(201)
    ).body.data;
    taskId = (
      await api(sales)
        .post('tasks', {
          name: '通知测试任务',
          customerId: customer.id,
          dueAt: new Date(Date.now() - 60000).toISOString(),
        })
        .expect(201)
    ).body.data.id;
    const queue = c.app.get<Queue>(getQueueToken('notifications'));
    const job = await queue.add(
      'scan',
      {},
      { jobId: 'notify-test-' + randomUUID(), removeOnComplete: true },
    );
    await job.finished();
    const data = (await api(sales).get('notifications').expect(200)).body.data;
    expect(data.total).toBe(1);
    expect(data.unread).toBe(1);
    expect(data.items[0].kind).toBe('TASK_OVERDUE');
    expect(data.items[0].resourceId).toBe(taskId);
    expect(data.items[0].resourceName).toBe('通知测试任务');
    expect(data.items[0].eventKey).toBeUndefined();
    noticeId = data.items[0].id;
    expect((await c.app.get(NotificationsService).scan()).created).toBe(0);
    expect(await c.dataSource.getRepository(NotificationEntity).count()).toBe(1);
  }, 30000);
  it('does not leak counts or allow another user to mark a message', async () => {
    expect((await api(other).get('notifications').expect(200)).body.data.total).toBe(0);
    await api(other)
      .post('notifications/read', { ids: [noticeId] })
      .expect(404);
    await api(sales)
      .post('notifications/read', { ids: [noticeId] })
      .expect(201);
    expect((await api(sales).get('notifications').expect(200)).body.data.unread).toBe(0);
    const first = (
      await c.dataSource.getRepository(NotificationEntity).findOneByOrFail({ id: noticeId })
    ).readAt;
    await api(sales)
      .post('notifications/read', { ids: [noticeId] })
      .expect(201);
    expect(
      (await c.dataSource.getRepository(NotificationEntity).findOneByOrFail({ id: noticeId }))
        .readAt,
    ).toEqual(first);
  });
  it('persists lead follow-up and signed-contract expiry reminders with deadline deduplication', async () => {
    const customer = (
      await api(sales).post('customers', { name: '到期测试客户', status: 'PROSPECT' }).expect(201)
    ).body.data;
    await api(sales)
      .post('leads', {
        name: '到期测试线索',
        companyName: '测试企业',
        contactName: '测试联系人',
        nextFollowUpAt: new Date(Date.now() - 60000).toISOString(),
      })
      .expect(201);
    const today = new Date().toISOString().slice(0, 10);
    const contract = (
      await api(sales)
        .post('contracts', {
          name: '到期测试合同',
          customerId: customer.id,
          amount: '10.00',
          signDate: today,
          expiryDate: today,
          archiveReference: '[验收] 原件参考',
        })
        .expect(201)
    ).body.data;
    await api(sales)
      .post('contracts/' + contract.id + '/status', { status: 'SIGNED', signedConfirmed: true })
      .expect(201);
    const service = c.app.get(NotificationsService);
    expect((await service.scan()).created).toBe(2);
    expect((await service.scan()).created).toBe(0);
    const data = (await api(sales).get('notifications').expect(200)).body.data;
    expect(data.items.map((n: { kind: string }) => n.kind)).toEqual(
      expect.arrayContaining(['FOLLOW_UP_OVERDUE', 'CONTRACT_EXPIRY']),
    );
  });
  it('marks every visible unread notice across pages for the current user only', async () => {
    const repo = c.dataSource.getRepository(NotificationEntity);
    expect((await api(sales).post('notifications/read-all', {}).expect(201)).body.data.unread).toBe(
      0,
    );

    const prefix = 'BULK_READ:' + randomUUID() + ':';
    const unreadRows = Array.from({ length: 41 }, (_, index) => ({
      recipientId: salesId,
      eventKey: prefix + 'unread:' + index,
      kind: 'SYSTEM',
      title: '批量已读测试消息 ' + index,
      resourceCode: null,
      resourceId: null,
    }));
    const fixedReadAt = new Date('2026-02-03T04:05:06.000Z');
    const otherKeys = [prefix + 'other:0', prefix + 'other:1'];
    await repo.insert([
      ...unreadRows,
      {
        recipientId: salesId,
        eventKey: prefix + 'already-read',
        kind: 'SYSTEM',
        title: '批量已读测试已读消息',
        resourceCode: null,
        resourceId: null,
        readAt: fixedReadAt,
      },
      ...otherKeys.map((eventKey, index) => ({
        recipientId: otherId,
        eventKey,
        kind: 'SYSTEM',
        title: '其他用户未读消息 ' + index,
        resourceCode: null,
        resourceId: null,
      })),
    ]);

    const pages: Array<{
      unread: number;
      items: Array<{ readAt: string | null }>;
    }> = [];
    for (const page of [1, 2, 3]) {
      pages.push(
        (
          await api(sales)
            .get('notifications?page=' + page + '&pageSize=20')
            .expect(200)
        ).body.data,
      );
    }
    const unreadPerPage = pages.map(
      (page) => page.items.filter((row) => row.readAt === null).length,
    );
    expect(pages[0].unread).toBe(41);
    expect(unreadPerPage.reduce((total, value) => total + value, 0)).toBe(41);
    expect(unreadPerPage.every((value) => value > 0)).toBe(true);

    const transaction = jest
      .spyOn(c.dataSource, 'transaction')
      .mockRejectedValueOnce(new Error('simulated notification update failure'));
    await api(sales).post('notifications/read-all', {}).expect(500);
    transaction.mockRestore();
    expect(await repo.count({ where: { recipientId: salesId, readAt: IsNull() } })).toBe(41);

    const result = (await api(sales).post('notifications/read-all', {}).expect(201)).body.data;
    expect(result).toEqual({ count: 41, unread: 0 });
    expect(await repo.count({ where: { recipientId: salesId, readAt: IsNull() } })).toBe(0);
    expect((await repo.findOneByOrFail({ eventKey: prefix + 'already-read' })).readAt).toEqual(
      fixedReadAt,
    );

    const otherData = (await api(other).get('notifications').expect(200)).body.data;
    expect(otherData.unread).toBe(2);
    expect(otherData.items.filter((row: { readAt: string | null }) => !row.readAt)).toHaveLength(2);

    expect((await api(sales).post('notifications/read-all', {}).expect(201)).body.data).toEqual({
      count: 0,
      unread: 0,
    });
    await request(c.app.getHttpServer()).post('/api/v1/notifications/read-all').expect(401);

    const newKey = prefix + 'after-bulk';
    await repo.insert({
      recipientId: salesId,
      eventKey: newKey,
      kind: 'SYSTEM',
      title: '批量已读后的新消息',
      resourceCode: null,
      resourceId: null,
    });
    expect((await api(sales).get('notifications').expect(200)).body.data.unread).toBe(1);
    expect((await repo.findOneByOrFail({ eventKey: newKey })).readAt).toBeNull();
    await repo.delete({ eventKey: newKey });

    await repo.delete({
      eventKey: In([
        ...unreadRows.map((row) => row.eventKey),
        prefix + 'already-read',
        ...otherKeys,
      ]),
    });
  });

  it('hides business notifications immediately after role revocation while preserving a private permission-change notice', async () => {
    await api(admin)
      .post('admin/users/' + salesId + '/roles', { roleIds: [] })
      .expect(200);
    const data = (await api(sales).get('notifications').expect(200)).body.data;
    expect(data.total).toBe(1);
    expect(data.items[0].kind).toBe('PERMISSION_CHANGED');
    expect(data.items[0].resourceId).toBeNull();
    expect(JSON.stringify(data)).not.toContain(taskId);
    await api(sales)
      .post('notifications/read', { ids: [noticeId] })
      .expect(404);
  });
});
