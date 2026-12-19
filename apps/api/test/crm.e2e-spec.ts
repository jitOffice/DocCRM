import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { closeTestApp, createTestApp, createTestUser, type TestContext } from './test-app';
import { seedCrm } from '../src/database/seeds/seed-crm';
import { RoleEntity } from '../src/database/entities/role.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { UserEntity } from '../src/database/entities/user.entity';
import { DepartmentEntity } from '../src/database/entities/department.entity';
import { DepartmentMemberEntity } from '../src/database/entities/department-member.entity';
import { PermissionEntity } from '../src/database/entities/permission.entity';
import { RolePermissionEntity } from '../src/database/entities/role-permission.entity';
import { CustomerEntity } from '../src/crm/entities/customer.entity';
import { ContactEntity } from '../src/crm/entities/contact.entity';
import { LeadEntity } from '../src/crm/entities/lead.entity';
import { DataShareEntity } from '../src/database/entities/data-share.entity';
import { RoleDataScopeEntity } from '../src/database/entities/role-data-scope.entity';
import { BusinessDocumentBindingEntity } from '../src/documents/business-document-binding.entity';

describe('CRM core / real MySQL and authorization', () => {
  let c: TestContext,
    a: string,
    b: string,
    manager: string,
    admin: string,
    aId: string,
    bId: string,
    managerId: string;
  const password = 'CrmTest-Only-2026!';
  async function login(email: string) {
    return (
      await request(c.app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email, password })
        .expect(200)
    ).body.data.accessToken as string;
  }
  const api = (token: string) => ({
    get: (path: string) =>
      request(c.app.getHttpServer())
        .get('/api/v1/' + path)
        .auth(token, { type: 'bearer' }),
    post: (path: string, body: object) =>
      request(c.app.getHttpServer())
        .post('/api/v1/' + path)
        .auth(token, { type: 'bearer' })
        .send(body),
    patch: (path: string, body: object) =>
      request(c.app.getHttpServer())
        .patch('/api/v1/' + path)
        .auth(token, { type: 'bearer' })
        .send(body),
    delete: (path: string) =>
      request(c.app.getHttpServer())
        .delete('/api/v1/' + path)
        .auth(token, { type: 'bearer' }),
  });
  beforeAll(async () => {
    c = await createTestApp();
    await c.rbacSeed.seedDefaults();
    await seedCrm(c.dataSource);
    const dep = await c.dataSource.getRepository(DepartmentEntity).save({
      id: randomUUID(),
      code: 'CRM_TEST',
      name: 'CRM 测试销售部',
      type: 'DEPARTMENT',
      status: 'ACTIVE',
    });
    for (const [email, roleCode] of [
      ['a@crm.test', 'SALES'],
      ['b@crm.test', 'SALES'],
      ['manager@crm.test', 'SALES_MANAGER'],
      ['admin@crm.test', 'SYS_ADMIN'],
    ]) {
      const user = await createTestUser(c, email, password);
      await c.dataSource.getRepository(UserEntity).update(user.id, { primaryDepartmentId: dep.id });
      const role = await c.dataSource.getRepository(RoleEntity).findOneByOrFail({ code: roleCode });
      await c.dataSource.getRepository(UserRoleEntity).insert({ userId: user.id, roleId: role.id });
      if (email.startsWith('a@')) aId = user.id;
      if (email.startsWith('b@')) bId = user.id;
      if (email.startsWith('manager')) managerId = user.id;
    }
    a = await login('a@crm.test');
    b = await login('b@crm.test');
    manager = await login('manager@crm.test');
    admin = await login('admin@crm.test');
  }, 90000);
  afterAll(async () => {
    if (c) await closeTestApp(c);
  });
  async function customer(name: string, token = a) {
    return (await api(token).post('customers', { name, status: 'PROSPECT' }).expect(201)).body
      .data as { id: string; name: string };
  }
  async function qualified(name: string) {
    const row = (
      await api(a)
        .post('leads', {
          name,
          companyName: name + '企业',
          contactName: '王先生',
          estimatedAmount: '0.30',
        })
        .expect(201)
    ).body.data;
    await api(a)
      .patch('leads/' + row.id, { status: 'FOLLOWING' })
      .expect(200);
    await api(a)
      .patch('leads/' + row.id, { status: 'QUALIFIED', qualification: '预算和需求已确认' })
      .expect(200);
    return row;
  }
  it('requires authentication and grants SYS_ADMIN company reads and business writes', async () => {
    await request(c.app.getHttpServer()).get('/api/v1/customers').expect(401);
    await api(admin).get('customers').expect(200);
    const created = await api(admin).post('customers', { name: '管理员写入客户' }).expect(201);
    expect(created.body.data.name).toBe('管理员写入客户');
    const dashboard = (await api(admin).get('reports/dashboard').expect(200)).body.data;
    expect(dashboard.customerCount).toBe(1);
    expect(dashboard.unavailable).toHaveLength(0);
  });
  it('keeps unconfigured JitWord authenticated and never exposes credentials', async () => {
    await request(c.app.getHttpServer()).get('/api/v1/jitword/status').expect(401);
    const status = (await api(a).get('jitword/status').expect(200)).body.data;
    expect(status.ticketIssuanceEnabled).toBe(false);
    expect(status.liveIntegrationVerified).toBe(false);
    expect(status.missingEnvironmentVariables).toContain('JITWORD_CLIENT_SECRET');
    expect(status).not.toHaveProperty('clientSecret');
  });
  it('filters rows and totals before paging; blocks cross-user reads and writes', async () => {
    const own = await customer('隔离客户甲'),
      other = await customer('隔离客户乙', b);
    const page = (await api(a).get('customers?pageSize=1&q=隔离客户').expect(200)).body.data;
    expect(page.total).toBe(1);
    expect(page.items.map((r: { id: string }) => r.id)).toEqual([own.id]);
    await api(a)
      .get('customers/' + other.id)
      .expect(404);
    await api(a)
      .patch('customers/' + other.id, { name: '越权修改' })
      .expect(403);
    await api(a).post('contacts', { name: '越权关联', customerId: other.id }).expect(403);
    await api(a).post('customers', { name: '任意负责人', ownerId: bId }).expect(403);
  });
  it('enforces department query policies and restrictive multi-role intersection', async () => {
    const before = (await api(manager).get('customers?q=隔离客户').expect(200)).body.data;
    expect(before.total).toBe(2);
    const sales = await c.dataSource.getRepository(RoleEntity).findOneByOrFail({ code: 'SALES' });
    await c.dataSource
      .getRepository(UserRoleEntity)
      .insert({ userId: managerId, roleId: sales.id });
    try {
      expect((await api(manager).get('customers?q=隔离客户').expect(200)).body.data.total).toBe(0);
    } finally {
      await c.dataSource
        .getRepository(UserRoleEntity)
        .delete({ userId: managerId, roleId: sales.id });
    }
  });
  it('returns only authorized owners and allows a manager to assign a lead', async () => {
    const self = (await api(a).get('crm/owners?resource=lead&action=create').expect(200)).body.data;
    expect(self.items.map((u: { id: string }) => u.id)).toEqual([aId]);
    const managed = (
      await api(manager)
        .post('leads', {
          name: '经理分配线索',
          companyName: '分配企业',
          contactName: '客户',
          ownerId: bId,
          status: 'ASSIGNED',
        })
        .expect(201)
    ).body.data;
    expect(managed.ownerId).toBe(bId);
    await api(a)
      .get('leads/' + managed.id)
      .expect(404);
    expect(
      (
        await api(b)
          .get('leads/' + managed.id)
          .expect(200)
      ).body.data.status,
    ).toBe('ASSIGNED');
  });
  it('rejects duplicate normalized customers and invalid runtime DTOs', async () => {
    await customer('重复 客户');
    await api(a).post('customers', { name: '重复客户' }).expect(409);
    await api(a)
      .post('leads', {
        name: '错误金额',
        companyName: '企业',
        contactName: '联系人',
        estimatedAmount: '0.001',
      })
      .expect(400);
    await api(a).post('customers', { name: '伪造范围', departmentId: randomUUID() }).expect(400);
  });
  it('keeps exactly one primary contact and validates customer/contact association', async () => {
    const p = await customer('联系人企业');
    const one = (
      await api(a)
        .post('contacts', { name: '张先生', customerId: p.id, isPrimary: true })
        .expect(201)
    ).body.data;
    const two = (
      await api(a)
        .post('contacts', { name: '李女士', customerId: p.id, isPrimary: true })
        .expect(201)
    ).body.data;
    expect(
      (
        await api(a)
          .get('contacts/' + one.id)
          .expect(200)
      ).body.data.isPrimary,
    ).toBe(false);
    expect(
      (
        await api(a)
          .get('contacts/' + two.id)
          .expect(200)
      ).body.data.isPrimary,
    ).toBe(true);
    const other = await customer('另一联系人企业');
    await api(a)
      .post('opportunities', { name: '错误联系人', customerId: other.id, primaryContactId: two.id })
      .expect(400);
    await api(a)
      .delete('customers/' + p.id)
      .expect(409);
  });
  it('links contact-only activities to the customer, filters by contact and protects referenced records', async () => {
    const p = await customer('联系人跟进归属客户');
    const contact = (
      await api(a)
        .post('contacts', {
          name: '周一鸣',
          customerId: p.id,
          phone: '13800000000',
          email: 'zhou@example.test',
        })
        .expect(201)
    ).body.data;
    const activity = (
      await api(a)
        .post('activities', {
          name: '联系人电话沟通',
          type: 'CALL',
          contactId: contact.id,
          content: '确认业务需求与下一步沟通时间。',
          occurredAt: '2026-11-19T09:30:00.000Z',
        })
        .expect(201)
    ).body.data;
    expect(activity.customerId).toBe(p.id);
    const filtered = (
      await api(a)
        .get('activities?contactId=' + contact.id)
        .expect(200)
    ).body.data;
    expect(filtered.total).toBe(1);
    expect(filtered.items[0].id).toBe(activity.id);
    await api(a)
      .delete('contacts/' + contact.id)
      .expect(409);

    const documentedCustomer = await customer('存在协同文档的客户');
    await c.dataSource.getRepository(BusinessDocumentBindingEntity).save(
      Object.assign(new BusinessDocumentBindingEntity(), {
        businessType: 'customer',
        businessId: documentedCustomer.id,
        docId: 'crm-delete-protection-' + randomUUID(),
        name: '客户业务资料',
        category: 'CONTRACT',
        description: null,
        status: 'ACTIVE',
        createdBy: aId,
        archivedBy: null,
        archivedAt: null,
      }),
    );
    await api(a)
      .delete('customers/' + documentedCustomer.id)
      .expect(409);
  });
  it('converts a qualified lead atomically and rejects concurrent duplicate conversion', async () => {
    const lead = await qualified('并发转化线索');
    const responses = await Promise.all([
      api(a).post('leads/' + lead.id + '/convert', {}),
      api(a).post('leads/' + lead.id + '/convert', {}),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    const success = responses.find((r) => r.status === 201)!.body.data;
    expect(success.contact.customerId).toBe(success.customer.id);
    expect(success.opportunity.sourceLeadId).toBe(lead.id);
    expect(success.lead.convertedBy).toBe(aId);
    await api(a)
      .patch('leads/' + lead.id, { name: '重写已转化线索' })
      .expect(409);
    const p = (await api(a).get('customers?q=并发转化线索').expect(200)).body.data;
    expect(p.total).toBe(1);
  });
  it('rolls back customer and conversion metadata if downstream permission fails', async () => {
    const lead = await qualified('回滚转化线索');
    const role = await c.dataSource.getRepository(RoleEntity).findOneByOrFail({ code: 'SALES' });
    const permission = await c.dataSource
      .getRepository(PermissionEntity)
      .findOneByOrFail({ code: 'crm:contact:create' });
    await c.dataSource
      .getRepository(RolePermissionEntity)
      .delete({ roleId: role.id, permissionId: permission.id });
    try {
      await api(a)
        .post('leads/' + lead.id + '/convert', {})
        .expect(403);
      expect(
        await c.dataSource.getRepository(CustomerEntity).countBy({ name: '回滚转化线索企业' }),
      ).toBe(0);
      expect(await c.dataSource.getRepository(ContactEntity).countBy({ name: '王先生' })).toBe(1);
      expect(
        (await c.dataSource.getRepository(LeadEntity).findOneByOrFail({ id: lead.id })).status,
      ).toBe('QUALIFIED');
    } finally {
      await c.dataSource
        .getRepository(RolePermissionEntity)
        .insert({ roleId: role.id, permissionId: permission.id });
    }
  });
  it('requires lead qualification and ordered opportunity transitions with closure reason', async () => {
    const lead = (
      await api(a)
        .post('leads', { name: '未合格', companyName: '未合格企业', contactName: '客户' })
        .expect(201)
    ).body.data;
    await api(a)
      .post('leads/' + lead.id + '/convert', {})
      .expect(400);
    const p = await customer('阶段校验客户');
    const op = (
      await api(a)
        .post('opportunities', {
          name: '真实商机',
          customerId: p.id,
          amount: '1234.56',
          expectedCloseDate: '2026-12-30',
        })
        .expect(201)
    ).body.data;
    await api(a)
      .post('opportunities/' + op.id + '/stage', { stage: 'WON', reason: '跳过阶段' })
      .expect(400);
    for (const stage of ['QUALIFICATION', 'PROPOSAL', 'NEGOTIATION'])
      await api(a)
        .post('opportunities/' + op.id + '/stage', { stage })
        .expect(201);
    await api(a)
      .post('opportunities/' + op.id + '/stage', { stage: 'WON' })
      .expect(400);
    const won = (
      await api(a)
        .post('opportunities/' + op.id + '/stage', { stage: 'WON', reason: '客户确认采购' })
        .expect(201)
    ).body.data;
    expect(won.probability).toBe(100);
    expect(won.closedAt).toBeTruthy();
    await api(a)
      .post('opportunities/' + op.id + '/stage', { stage: 'LOST', reason: '重复关闭' })
      .expect(409);
  });
  it('persists task completion, activities, masked audit and exact database statistics', async () => {
    const p = await customer('统计客户');
    const task = (
      await api(a)
        .post('tasks', { name: '完成回访', customerId: p.id, dueAt: '2026-11-01T09:00:00Z' })
        .expect(201)
    ).body.data;
    const completed = (
      await api(a)
        .patch('tasks/' + task.id, { status: 'COMPLETED' })
        .expect(200)
    ).body.data;
    expect(completed.completedAt).toBeTruthy();
    await api(a)
      .post('activities', {
        name: '客户电话',
        customerId: p.id,
        content: '敏感沟通正文不进入审计',
        occurredAt: '2026-11-13T08:00:00Z',
      })
      .expect(201);
    await api(a)
      .post('opportunities', { name: '精度一', customerId: p.id, amount: '0.10' })
      .expect(201);
    await api(a)
      .post('opportunities', { name: '精度二', customerId: p.id, amount: '0.20' })
      .expect(201);
    await api(a)
      .post('opportunities', {
        name: '不同币种不混加',
        customerId: p.id,
        amount: '100.00',
        currency: 'USD',
      })
      .expect(201);
    const d = (await api(a).get('reports/dashboard').expect(200)).body.data;
    expect(d.opportunityCount).toBe(5);
    expect(d.openAmount).toBe('0.60');
    expect(d.wonAmount).toBe('1234.56');
    const fresh = (
      await api(a)
        .get('customers/' + p.id)
        .expect(200)
    ).body.data;
    expect(fresh.name).toBe(p.name);
    expect(Math.abs(Date.now() - new Date(fresh.createdAt).getTime())).toBeLessThan(60000);
    const history = (
      await api(a)
        .get('customers/' + p.id + '/history')
        .expect(200)
    ).body.data;
    expect(history.total).toBeGreaterThan(0);
    expect(JSON.stringify(history)).not.toContain('敏感沟通正文');
  });
  it('SHARED scope remains restrictive, expires, and never expands another role', async () => {
    const own = await customer('共享客户');
    const role = await c.dataSource
      .getRepository(RoleEntity)
      .save({ code: 'SHARED_TEST', name: '共享只读', status: 'ACTIVE', isSystem: false });
    const read = await c.dataSource
      .getRepository(PermissionEntity)
      .findOneByOrFail({ code: 'crm:customer:read' });
    await c.dataSource
      .getRepository(RolePermissionEntity)
      .insert({ roleId: role.id, permissionId: read.id });
    await c.dataSource.getRepository(RoleDataScopeEntity).insert({
      roleId: role.id,
      resourceCode: 'customer',
      action: 'read',
      scopeType: 'SHARED',
      includeDescendants: false,
    });
    const sharedUser = await createTestUser(c, 'shared@crm.test', password);
    await c.dataSource
      .getRepository(UserRoleEntity)
      .insert({ userId: sharedUser.id, roleId: role.id });
    const token = await login('shared@crm.test');
    await api(a)
      .post('customers/' + own.id + '/shares', {
        userId: sharedUser.id,
        action: 'read',
        expiresAt: '2099-01-01T00:00:00Z',
      })
      .expect(201);
    expect((await api(token).get('customers').expect(200)).body.data.total).toBe(1);
    await c.dataSource
      .getRepository(DataShareEntity)
      .update({ granteeId: sharedUser.id }, { expiresAt: new Date('2000-01-01') });
    expect((await api(token).get('customers').expect(200)).body.data.total).toBe(0);
  });
  it('keeps stage board totals, cards and lead-source statistics inside the same current authorization', async () => {
    const own = await customer('看板统计客户 A');
    const foreign = await customer('看板统计客户 B', b);
    for (const [token, parent, amount, currency] of [
      [a, own.id, '0.30', 'CNY'],
      [a, own.id, '10.00', 'USD'],
      [b, foreign.id, '999.00', 'CNY'],
    ])
      await api(token)
        .post('opportunities', { name: '看板统计商机', customerId: parent, amount, currency })
        .expect(201);
    for (let i = 0; i < 21; i++)
      await api(a)
        .post('opportunities', {
          name: '看板统计补充 ' + i,
          customerId: own.id,
          amount: '0.00',
          currency: 'CNY',
        })
        .expect(201);
    const board = (
      await api(a)
        .get('opportunities/board?q=' + encodeURIComponent('看板统计'))
        .expect(200)
    ).body.data;
    expect(board.columns).toHaveLength(6);
    const discovery = board.columns.find((col: { stage: string }) => col.stage === 'DISCOVERY');
    expect(discovery.count).toBe(23);
    expect(discovery.amountCny).toBe('0.30');
    expect(discovery.items).toHaveLength(20);
    expect(discovery.hasMore).toBe(true);
    expect(discovery.items.every((r: { ownerId: string }) => r.ownerId === aId)).toBe(true);
    await api(admin).get('opportunities/board').expect(200);
    for (const [token, source] of [
      [a, '官网'],
      [a, '官网'],
      [a, '转介绍'],
      [b, '不应出现的来源'],
    ])
      await api(token)
        .post('leads', {
          name: '来源统计测试',
          companyName: '来源统计企业',
          contactName: '联系人',
          source,
        })
        .expect(201);
    const stats = (
      await api(a)
        .get('leads/sources?q=' + encodeURIComponent('来源统计测试'))
        .expect(200)
    ).body.data;
    expect(stats.total).toBe(3);
    expect(stats.items).toEqual([
      { source: '官网', count: 2, convertedCount: 0 },
      { source: '转介绍', count: 1, convertedCount: 0 },
    ]);
    await api(admin).get('leads/sources').expect(200);
  });
  it('bounds source groups without losing authorized totals', async () => {
    for (let i = 0; i < 51; i++)
      await api(a)
        .post('leads', {
          name: '来源上限测试 ' + i,
          companyName: '分组企业',
          contactName: '联系人',
          source: '分类' + String(i).padStart(2, '0'),
        })
        .expect(201);
    const data = (
      await api(a)
        .get('leads/sources?q=' + encodeURIComponent('来源上限测试'))
        .expect(200)
    ).body.data;
    expect(data.total).toBe(51);
    expect(data.groupLimit).toBe(50);
    expect(data.items).toHaveLength(51);
    expect(data.items.filter((r: { isOther?: boolean }) => r.isOther)).toEqual([
      { source: '其他来源（汇总）', count: 1, convertedCount: 0, isOther: true },
    ]);
    expect(data.items.reduce((n: number, r: { count: number }) => n + r.count, 0)).toBe(51);
  });
  it('shares a customer so the receiver can list, search and open it without gaining edit or share rights', async () => {
    const shared = await customer('共享授权客户-甲');
    const hidden = await customer('未共享客户-甲');
    expect((await api(b).get('customers?q=客户-甲').expect(200)).body.data.total).toBe(0);
    const share = (
      await api(a)
        .post('customers/' + shared.id + '/shares', { userId: bId, action: 'read' })
        .expect(201)
    ).body.data as { id: string; expiresAt: string | null };
    expect(share.expiresAt).toBeNull();
    const stored = await c.dataSource
      .getRepository(DataShareEntity)
      .findOneByOrFail({ id: share.id });
    expect(stored).toMatchObject({
      resourceCode: 'customer',
      resourceId: shared.id,
      action: 'read',
      granteeType: 'USER',
      granteeId: bId,
      grantedBy: aId,
    });
    const list = (await api(b).get('customers?q=客户-甲').expect(200)).body.data;
    expect(list.total).toBe(1);
    expect(list.items.map((r: { id: string }) => r.id)).toEqual([shared.id]);
    expect(
      (
        await api(b)
          .get('customers/' + shared.id)
          .expect(200)
      ).body.data.name,
    ).toBe(shared.name);
    await api(b)
      .patch('customers/' + shared.id, { name: '越权改名' })
      .expect(403);
    await api(b)
      .delete('customers/' + shared.id)
      .expect(403);
    await api(b)
      .post('customers/' + shared.id + '/shares', { userId: bId, action: 'read' })
      .expect(403);
    await api(b)
      .get('customers/' + hidden.id)
      .expect(404);
  });
  it('enforces the share expiry on list, search, detail and history', async () => {
    const row = await customer('到期授权客户-乙');
    await api(a)
      .post('customers/' + row.id + '/shares', {
        userId: bId,
        action: 'read',
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      })
      .expect(201);
    expect((await api(b).get('customers?q=到期授权客户-乙').expect(200)).body.data.total).toBe(1);
    expect(
      (
        await api(b)
          .get('customers/' + row.id)
          .expect(200)
      ).body.data.id,
    ).toBe(row.id);
    await c.dataSource
      .getRepository(DataShareEntity)
      .update({ resourceId: row.id }, { expiresAt: new Date(Date.now() - 60_000) });
    expect((await api(b).get('customers?q=到期授权客户-乙').expect(200)).body.data.total).toBe(0);
    await api(b)
      .get('customers/' + row.id)
      .expect(404);
    await api(b)
      .get('customers/' + row.id + '/history')
      .expect(404);
  });
  it('revokes a share immediately for list, search, detail and history', async () => {
    const row = await customer('撤销授权客户-丙');
    const share = (
      await api(a)
        .post('customers/' + row.id + '/shares', { userId: bId, action: 'read' })
        .expect(201)
    ).body.data as { id: string };
    expect((await api(b).get('customers?q=撤销授权客户-丙').expect(200)).body.data.total).toBe(1);
    await api(a)
      .delete('customers/' + row.id + '/shares/' + share.id)
      .expect(200);
    expect(await c.dataSource.getRepository(DataShareEntity).countBy({ resourceId: row.id })).toBe(
      0,
    );
    expect((await api(b).get('customers?q=撤销授权客户-丙').expect(200)).body.data.total).toBe(0);
    await api(b)
      .get('customers/' + row.id)
      .expect(404);
    await api(b)
      .get('customers/' + row.id + '/history')
      .expect(404);
  });
  it('validates share targets and never lets a share replace module permissions', async () => {
    const row = await customer('共享校验客户-丁');
    await api(a)
      .post('customers/' + row.id + '/shares', { userId: randomUUID(), action: 'read' })
      .expect(400);
    const disabled = await createTestUser(c, 'disabled-target@crm.test', password);
    await c.dataSource.getRepository(UserEntity).update(disabled.id, { status: 'DISABLED' });
    await api(a)
      .post('customers/' + row.id + '/shares', { userId: disabled.id, action: 'read' })
      .expect(400);
    await api(a)
      .post('customers/' + row.id + '/shares', {
        userId: bId,
        action: 'read',
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
      })
      .expect(400);
    const role = await c.dataSource.getRepository(RoleEntity).save({
      code: 'NO_READ_TEST',
      name: '无读取权限',
      status: 'ACTIVE',
      isSystem: false,
    });
    await c.dataSource.getRepository(RoleDataScopeEntity).insert({
      roleId: role.id,
      resourceCode: 'customer',
      action: 'read',
      scopeType: 'SELF',
      includeDescendants: false,
    });
    const outsider = await createTestUser(c, 'no-read@crm.test', password);
    await c.dataSource
      .getRepository(UserRoleEntity)
      .insert({ userId: outsider.id, roleId: role.id });
    await c.dataSource.getRepository(DataShareEntity).insert({
      resourceCode: 'customer',
      resourceId: row.id,
      action: 'read',
      granteeType: 'USER',
      granteeId: outsider.id,
      grantedBy: aId,
      expiresAt: null,
    });
    const outsiderToken = await login('no-read@crm.test');
    await api(outsiderToken).get('customers').expect(403);
    await api(outsiderToken)
      .get('customers/' + row.id)
      .expect(403);
  });
  it('invalidates shares granted by a user who is later disabled', async () => {
    const grantor = await createTestUser(c, 'grantor@crm.test', password);
    const salesRole = await c.dataSource
      .getRepository(RoleEntity)
      .findOneByOrFail({ code: 'SALES' });
    await c.dataSource
      .getRepository(UserRoleEntity)
      .insert({ userId: grantor.id, roleId: salesRole.id });
    const grantorToken = await login('grantor@crm.test');
    const row = (
      await api(grantorToken).post('customers', { name: '停用授予人客户-戊' }).expect(201)
    ).body.data as { id: string };
    await api(grantorToken)
      .post('customers/' + row.id + '/shares', { userId: bId, action: 'read' })
      .expect(201);
    expect((await api(b).get('customers?q=停用授予人客户-戊').expect(200)).body.data.total).toBe(1);
    await c.dataSource.getRepository(UserEntity).update(grantor.id, { status: 'DISABLED' });
    expect((await api(b).get('customers?q=停用授予人客户-戊').expect(200)).body.data.total).toBe(0);
    await api(b)
      .get('customers/' + row.id)
      .expect(404);
    await c.dataSource.getRepository(DataShareEntity).delete({ resourceId: row.id });
  });
  it('keeps TEAM scope limited to records of the member team', async () => {
    const team = await c.dataSource.getRepository(DepartmentEntity).save({
      id: randomUUID(),
      code: 'CRM_TEAM_TEST',
      name: 'CRM 测试小组',
      type: 'TEAM',
      status: 'ACTIVE',
    });
    await c.dataSource
      .getRepository(DepartmentMemberEntity)
      .insert({ userId: bId, departmentId: team.id });
    const inside = (
      await api(b).post('customers', { name: '团队客户-己', teamId: team.id }).expect(201)
    ).body.data as { id: string };
    const outside = await customer('非团队客户-己');
    const role = await c.dataSource.getRepository(RoleEntity).save({
      code: 'TEAM_TEST',
      name: '团队只读',
      status: 'ACTIVE',
      isSystem: false,
    });
    const read = await c.dataSource
      .getRepository(PermissionEntity)
      .findOneByOrFail({ code: 'crm:customer:read' });
    await c.dataSource
      .getRepository(RolePermissionEntity)
      .insert({ roleId: role.id, permissionId: read.id });
    await c.dataSource.getRepository(RoleDataScopeEntity).insert({
      roleId: role.id,
      resourceCode: 'customer',
      action: 'read',
      scopeType: 'TEAM',
      includeDescendants: false,
    });
    const member = await createTestUser(c, 'team-member@crm.test', password);
    await c.dataSource.getRepository(UserRoleEntity).insert({ userId: member.id, roleId: role.id });
    await c.dataSource
      .getRepository(DepartmentMemberEntity)
      .insert({ userId: member.id, departmentId: team.id });
    const token = await login('team-member@crm.test');
    const list = (await api(token).get('customers?q=团队客户-己').expect(200)).body.data;
    expect(list.total).toBe(1);
    expect(list.items.map((r: { id: string }) => r.id)).toEqual([inside.id]);
    expect(
      (
        await api(token)
          .get('customers/' + inside.id)
          .expect(200)
      ).body.data.id,
    ).toBe(inside.id);
    await api(token)
      .get('customers/' + outside.id)
      .expect(404);
  });
  it('transfers lead ownership to another active handler and notifies once', async () => {
    const created = (
      await api(a)
        .post('leads', {
          name: '转交线索-庚',
          companyName: '转交企业',
          contactName: '王先生',
          estimatedAmount: '1.00',
        })
        .expect(201)
    ).body.data as { id: string; status: string; departmentId: string | null };
    expect(created.status).toBe('NEW');
    const moved = (
      await api(manager)
        .patch('leads/' + created.id, { ownerId: bId })
        .expect(200)
    ).body.data as { ownerId: string; departmentId: string | null; status: string };
    expect(moved.ownerId).toBe(bId);
    expect(moved.departmentId).toBe(created.departmentId);
    expect(moved.status).toBe('ASSIGNED');

    const bMine = (
      await api(b)
        .get('leads?ownerId=' + bId + '&q=转交线索-庚')
        .expect(200)
    ).body.data;
    expect(bMine.items.map((row: { id: string }) => row.id)).toContain(created.id);
    const aMine = (
      await api(a)
        .get('leads?ownerId=' + aId + '&q=转交线索-庚')
        .expect(200)
    ).body.data;
    expect(aMine.total).toBe(0);
    await api(a)
      .get('leads/' + created.id)
      .expect(404);

    const notices = (await c.dataSource.query(
      "SELECT title FROM sys_notification WHERE recipient_id=? AND resource_id=? AND kind='ASSIGNED'",
      [bId, created.id],
    )) as Array<{ title: string }>;
    expect(notices).toHaveLength(1);
    expect(notices[0].title).toContain('线索');

    await api(manager)
      .patch('leads/' + created.id, { ownerId: bId })
      .expect(200);
    const repeated = (await c.dataSource.query(
      "SELECT id FROM sys_notification WHERE recipient_id=? AND resource_id=? AND kind='ASSIGNED'",
      [bId, created.id],
    )) as unknown[];
    expect(repeated).toHaveLength(1);
  });
  it('transfers an opportunity with minimal linked authorization and revokes it on the next transfer', async () => {
    const dep2 = await c.dataSource.getRepository(DepartmentEntity).save({
      id: randomUUID(),
      code: 'CRM_TRANSFER_TARGET',
      name: 'CRM 转交目标部门',
      type: 'DEPARTMENT',
      status: 'ACTIVE',
    });
    const outsider = await createTestUser(c, 'transfer-target@crm.test', password);
    await c.dataSource
      .getRepository(UserEntity)
      .update(outsider.id, { primaryDepartmentId: dep2.id });
    const salesRole = await c.dataSource
      .getRepository(RoleEntity)
      .findOneByOrFail({ code: 'SALES' });
    await c.dataSource
      .getRepository(UserRoleEntity)
      .insert({ userId: outsider.id, roleId: salesRole.id });
    const outsiderToken = await login('transfer-target@crm.test');

    const account = await customer('转交客户-商机');
    const contact = (
      await api(a)
        .post('contacts', { name: '转交联系人', customerId: account.id, isPrimary: true })
        .expect(201)
    ).body.data as { id: string };
    const opportunity = (
      await api(a)
        .post('opportunities', {
          name: '转交商机-辛',
          customerId: account.id,
          primaryContactId: contact.id,
          amount: '100.00',
          currency: 'CNY',
        })
        .expect(201)
    ).body.data as { id: string; stage: string };

    const moved = (
      await api(admin)
        .patch('opportunities/' + opportunity.id, { ownerId: outsider.id })
        .expect(200)
    ).body.data as { ownerId: string; departmentId: string | null; stage: string };
    expect(moved.ownerId).toBe(outsider.id);
    expect(moved.departmentId).toBe(dep2.id);
    expect(moved.stage).toBe(opportunity.stage);

    const list = (
      await api(outsiderToken)
        .get('opportunities?ownerId=' + outsider.id + '&q=转交商机-辛')
        .expect(200)
    ).body.data;
    expect(list.items.map((row: { id: string }) => row.id)).toContain(opportunity.id);
    await api(outsiderToken)
      .get('opportunities/' + opportunity.id)
      .expect(200);

    const shares = await c.dataSource.getRepository(DataShareEntity).find({
      where: {
        source: 'OWNER_ASSIGNMENT',
        sourceResourceCode: 'opportunity',
        sourceResourceId: opportunity.id,
      },
    });
    expect(shares.map((share) => share.resourceCode).sort()).toEqual(['contact', 'customer']);
    expect(shares.every((share) => share.granteeId === outsider.id)).toBe(true);

    const notices = (await c.dataSource.query(
      "SELECT title FROM sys_notification WHERE recipient_id=? AND resource_id=? AND kind='ASSIGNED'",
      [outsider.id, opportunity.id],
    )) as Array<{ title: string }>;
    expect(notices).toHaveLength(1);
    expect(notices[0].title).toContain('商机');

    await api(admin)
      .patch('opportunities/' + opportunity.id, { ownerId: managerId })
      .expect(200);
    const remaining = await c.dataSource.getRepository(DataShareEntity).find({
      where: {
        source: 'OWNER_ASSIGNMENT',
        sourceResourceCode: 'opportunity',
        sourceResourceId: opportunity.id,
      },
    });
    expect(remaining).toHaveLength(0);
    await api(manager)
      .get('opportunities/' + opportunity.id)
      .expect(200);
    await api(outsiderToken)
      .get('opportunities/' + opportunity.id)
      .expect(404);
  });
  it('excludes read-only and disabled users from owner candidates and rejects direct assignment', async () => {
    const depId = (await c.dataSource.getRepository(UserEntity).findOneByOrFail({ id: aId }))
      .primaryDepartmentId!;
    const readonlyRole = await c.dataSource.getRepository(RoleEntity).save({
      id: randomUUID(),
      code: 'LEAD_READONLY_TEST',
      name: '线索只读测试',
      status: 'ACTIVE',
      isSystem: false,
    });
    const leadRead = await c.dataSource
      .getRepository(PermissionEntity)
      .findOneByOrFail({ code: 'crm:lead:read' });
    await c.dataSource
      .getRepository(RolePermissionEntity)
      .insert({ roleId: readonlyRole.id, permissionId: leadRead.id });
    await c.dataSource.getRepository(RoleDataScopeEntity).insert({
      roleId: readonlyRole.id,
      resourceCode: 'lead',
      action: 'read',
      scopeType: 'SELF',
      includeDescendants: false,
    });
    const readonly = await createTestUser(c, 'lead-readonly@crm.test', password);
    await c.dataSource
      .getRepository(UserEntity)
      .update(readonly.id, { primaryDepartmentId: depId });
    await c.dataSource
      .getRepository(UserRoleEntity)
      .insert({ userId: readonly.id, roleId: readonlyRole.id });

    const disabled = await createTestUser(c, 'lead-disabled@crm.test', password);
    await c.dataSource.getRepository(UserEntity).update(disabled.id, {
      primaryDepartmentId: depId,
      status: 'DISABLED',
    });
    const salesRole = await c.dataSource
      .getRepository(RoleEntity)
      .findOneByOrFail({ code: 'SALES' });
    await c.dataSource
      .getRepository(UserRoleEntity)
      .insert({ userId: disabled.id, roleId: salesRole.id });

    const lead = (
      await api(a)
        .post('leads', {
          name: '候选校验线索-壬',
          companyName: '候选校验企业',
          contactName: '李女士',
        })
        .expect(201)
    ).body.data as { id: string };

    const candidates = (
      await api(manager)
        .get('crm/owners?resource=lead&action=update&recordId=' + lead.id)
        .expect(200)
    ).body.data;
    const candidateIds = candidates.items.map((person: { id: string }) => person.id);
    expect(candidateIds).not.toContain(readonly.id);
    expect(candidateIds).not.toContain(disabled.id);

    await api(admin)
      .patch('leads/' + lead.id, { ownerId: readonly.id })
      .expect(400);
    await api(admin)
      .patch('leads/' + lead.id, { ownerId: disabled.id })
      .expect(400);
    await api(manager)
      .get('crm/owners?resource=lead&action=update&recordId=' + randomUUID())
      .expect(404);
  });
});
