import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createTestApp, createTestUser, closeTestApp, type TestContext } from './test-app';
import { seedCrm } from '../src/database/seeds/seed-crm';
import { seedFinance } from '../src/database/seeds/seed-finance';
import { CRM_ENTITIES } from '../src/crm/entities';
import { FINANCE_ENTITIES } from '../src/finance/entities';
import { RoleEntity } from '../src/database/entities/role.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { UserEntity } from '../src/database/entities/user.entity';
import { DepartmentEntity } from '../src/database/entities/department.entity';
import { DepartmentMemberEntity } from '../src/database/entities/department-member.entity';
import { PermissionEntity } from '../src/database/entities/permission.entity';
import { RolePermissionEntity } from '../src/database/entities/role-permission.entity';
import { DeliveryProjectEntity, DeliveryMilestoneEntity } from '../src/operations/delivery.entity';
import { ServiceTicketEntity } from '../src/operations/ticket.entity';
import { SuccessPlanEntity } from '../src/operations/success-plan.entity';
import { GraphService } from '../src/graph/graph.module';
import { SYSTEM_ADMIN_DATA_SCOPE_SEEDS } from '../src/rbac/data-scope-policy';

interface BusinessSet {
  customer: string;
  contact: string;
  lead: string;
  opportunity: string;
  task: string;
  activity: string;
  quote: string;
  contract: string;
  plan: string;
  delivery: string;
  ticket: string;
  success: string;
}

jest.setTimeout(300000);

describe('SYS_ADMIN full permissions and company-wide data scope (real JWT / MySQL)', () => {
  let c: TestContext;
  const tokens: Record<string, string> = {};
  const users: Record<string, string> = {};
  const departments: Record<string, string> = {};
  const sets: Record<string, BusinessSet> = {};
  const extraCustomers: Record<string, string> = {};
  const password = 'AdminFull-Test-2026!';
  const http = () => request(c.app.getHttpServer());
  const auth = (who: string) => ({ Authorization: 'Bearer ' + tokens[who] });
  const get = (who: string, url: string) => http().get('/api/v1/' + url).set(auth(who));
  const post = (who: string, url: string, body: object) =>
    http().post('/api/v1/' + url).set(auth(who)).send(body);
  const patch = (who: string, url: string, body: object) =>
    http().patch('/api/v1/' + url).set(auth(who)).send(body);
  const remove = (who: string, url: string) => http().delete('/api/v1/' + url).set(auth(who));

  async function createDepartment(
    name: string,
    code: string,
    type: 'COMPANY' | 'DEPARTMENT' | 'TEAM',
    parentId: string | null,
  ): Promise<string> {
    const row = await c.dataSource.getRepository(DepartmentEntity).save({
      name,
      code,
      type,
      parentId,
      status: 'ACTIVE',
    });
    return row.id;
  }

  async function createMember(
    name: string,
    departmentId: string | null,
    roles: string[],
  ): Promise<void> {
    const user = await createTestUser(c, name + '@admin-full.test', password, '全权测试' + name);
    users[name] = user.id;
    if (departmentId)
      await c.dataSource
        .getRepository(UserEntity)
        .update(user.id, { primaryDepartmentId: departmentId });
    for (const code of roles) {
      const role = await c.dataSource.getRepository(RoleEntity).findOneByOrFail({ code });
      await c.dataSource.getRepository(UserRoleEntity).insert({ userId: user.id, roleId: role.id });
    }
    const login = await post(name, 'auth/login', {
      email: name + '@admin-full.test',
      password,
    }).expect(200);
    tokens[name] = login.body.data.accessToken as string;
  }

  async function createBusinessSet(
    owner: string,
    departmentId: string,
    label: string,
  ): Promise<BusinessSet> {
    const own = { ownerId: users[owner], departmentId, teamId: null };
    const customer = await c.dataSource.getRepository(CRM_ENTITIES.customer).save({
      ...own,
      customerCode: randomUUID(),
      name: label + '客户',
      normalizedName: label + '客户',
      customerType: 'ENTERPRISE',
      status: 'PROSPECT',
    });
    const contact = await c.dataSource.getRepository(CRM_ENTITIES.contact).save({
      ...own,
      name: label + '联系人',
      customerId: customer.id,
      isPrimary: true,
    });
    const lead = await c.dataSource.getRepository(CRM_ENTITIES.lead).save({
      ...own,
      leadCode: randomUUID(),
      name: label + '线索',
      companyName: label + '企业',
      contactName: '联系人',
      estimatedAmount: '100.00',
      status: 'NEW',
    });
    const opportunity = await c.dataSource.getRepository(CRM_ENTITIES.opportunity).save({
      ...own,
      opportunityCode: randomUUID(),
      name: label + '商机',
      customerId: customer.id,
      primaryContactId: contact.id,
      amount: '1000.00',
      currency: 'CNY',
      stage: 'DISCOVERY',
      riskLevel: 'LOW',
      probability: 10,
    });
    const task = await c.dataSource.getRepository(CRM_ENTITIES.task).save({
      ...own,
      name: label + '任务',
      customerId: customer.id,
      dueAt: new Date(Date.now() + 86400000),
      status: 'TODO',
      priority: 'MEDIUM',
    });
    const activity = await c.dataSource.getRepository(CRM_ENTITIES.activity).save({
      ...own,
      name: label + '跟进',
      content: '真实权限与数据范围集成测试',
      type: 'CALL',
      occurredAt: new Date(),
      customerId: customer.id,
    });
    const quote = await c.dataSource.getRepository(FINANCE_ENTITIES.QuoteEntity).save({
      ...own,
      name: label + '报价',
      quoteCode: randomUUID(),
      customerId: customer.id,
      currency: 'CNY',
      items: [],
      netAmount: '1000.00',
      taxAmount: '0.00',
      totalAmount: '1000.00',
      status: 'DRAFT',
    });
    const contract = await c.dataSource.getRepository(FINANCE_ENTITIES.ContractEntity).save({
      ...own,
      name: label + '合同',
      contractCode: randomUUID(),
      customerId: customer.id,
      amount: '1000.00',
      currency: 'CNY',
      status: 'SIGNED',
      signDate: '2026-01-01',
      archiveReference: 'ADMIN-FULL-' + label,
    });
    const revision = randomUUID();
    await c.dataSource.query(
      'INSERT INTO contract_revision(id,owner_id,department_id,contract_id,version,actor_id,snapshot) VALUES (?,?,?,?,1,?,?)',
      [revision, users[owner], departmentId, contract.id, users[owner], JSON.stringify({ amount: '1000.00' })],
    );
    const plan = await c.dataSource.getRepository(FINANCE_ENTITIES.PaymentPlanEntity).save({
      ...own,
      name: label + '应收计划',
      contractId: contract.id,
      contractRevisionId: revision,
      currency: 'CNY',
      amount: '100.00',
      receivedAmount: '0.00',
      dueDate: '2026-12-31',
      status: 'PENDING',
    });
    const delivery = await c.dataSource.getRepository(DeliveryProjectEntity).save({
      ...own,
      name: label + '交付项目',
      contractId: contract.id,
      startDate: '2026-01-01',
      dueDate: '2026-12-31',
      status: 'PLANNED',
    });
    await c.dataSource.getRepository(DeliveryMilestoneEntity).save({
      ...own,
      projectId: delivery.id,
      name: label + '交付任务',
      dueDate: '2026-12-31',
      status: 'TODO',
      progress: 0,
    });
    const ticket = await c.dataSource.getRepository(ServiceTicketEntity).save({
      ...own,
      ticketCode: randomUUID(),
      name: label + '服务工单',
      description: '真实权限与数据范围集成测试',
      customerId: customer.id,
      contactId: contact.id,
      contractId: contract.id,
      deliveryId: delivery.id,
      createdBy: users[owner],
      status: 'NEW',
      responseDueAt: new Date(Date.now() + 86400000),
      dueAt: new Date(Date.now() + 172800000),
    });
    const success = await c.dataSource.getRepository(SuccessPlanEntity).save({
      ...own,
      name: label + '成功计划',
      customerId: customer.id,
      contractId: contract.id,
      ticketId: null,
      opportunityId: opportunity.id,
      taskId: task.id,
      outcomeContractId: null,
      kind: 'RENEWAL',
      status: 'IN_PROGRESS',
      health: 'HEALTHY',
      assessment: '真实权限与数据范围集成测试',
      targetDate: '2026-12-31',
      nextFollowUpAt: new Date(Date.now() + 86400000),
      expectedAmount: '1000.00',
      currency: 'CNY',
      version: 1,
    });
    return {
      customer: customer.id,
      contact: contact.id,
      lead: lead.id,
      opportunity: opportunity.id,
      task: task.id,
      activity: activity.id,
      quote: quote.id,
      contract: contract.id,
      plan: plan.id,
      delivery: delivery.id,
      ticket: ticket.id,
      success: success.id,
    };
  }

  beforeAll(async () => {
    c = await createTestApp();
    console.log('phase: app');
    await c.rbacSeed.seedDefaults();
    console.log('phase: rbac seed');
    await seedCrm(c.dataSource);
    console.log('phase: crm seed');
    await seedFinance(c.dataSource);
    console.log('phase: finance seed');
    await c.app.get(GraphService).execute('MATCH (n:DocCRMEntity) DETACH DELETE n');
    console.log('phase: graph clear');

    const company = await createDepartment('全权测试公司', 'ADMIN_FULL_COMPANY', 'COMPANY', null);
    departments.sales1 = await createDepartment(
      '销售一部',
      'ADMIN_FULL_SALES1',
      'DEPARTMENT',
      company,
    );
    departments.sales2 = await createDepartment(
      '销售二部',
      'ADMIN_FULL_SALES2',
      'DEPARTMENT',
      company,
    );
    departments.finance = await createDepartment(
      '财务部',
      'ADMIN_FULL_FINANCE',
      'DEPARTMENT',
      company,
    );
    departments.legal = await createDepartment('法务部', 'ADMIN_FULL_LEGAL', 'DEPARTMENT', company);
    console.log('phase: departments');

    await createMember('admin', null, ['SYS_ADMIN']);
    await createMember('sales1', departments.sales1, ['SALES']);
    await createMember('sales2', departments.sales2, ['SALES']);
    await createMember('manager2', departments.sales2, ['SALES_MANAGER']);
    await createMember('finance', departments.finance, ['FINANCE']);
    await createMember('legal', departments.legal, ['LEGAL']);
    await createMember('multi', departments.sales1, ['SALES', 'LEGAL']);
    await createMember('plain', departments.sales1, []);
    await c.dataSource
      .getRepository(DepartmentMemberEntity)
      .insert({ userId: users.admin, departmentId: departments.sales2 });
    console.log('phase: members');

    sets.sales1 = await createBusinessSet('sales1', departments.sales1, '销售一部');
    console.log('phase: set 1');
    sets.sales2 = await createBusinessSet('sales2', departments.sales2, '销售二部');
    console.log('phase: set 2');
    for (const [name, owner, departmentId] of [
      ['finance', 'finance', departments.finance],
      ['legal', 'legal', departments.legal],
    ] as const) {
      const own = { ownerId: users[owner], departmentId, teamId: null };
      extraCustomers[name] = (
        await c.dataSource.getRepository(CRM_ENTITIES.customer).save({
          ...own,
          customerCode: randomUUID(),
          name: name + '部门客户',
          normalizedName: name + '部门客户',
          customerType: 'ENTERPRISE',
          status: 'PROSPECT',
        })
      ).id;
    }
    extraCustomers.standalone = (
      await c.dataSource.getRepository(CRM_ENTITIES.customer).save({
        ownerId: users.sales2,
        departmentId: departments.sales2,
        name: '待管理员删除客户',
        customerCode: randomUUID(),
        normalizedName: '待管理员删除客户',
        customerType: 'ENTERPRISE',
        status: 'PROSPECT',
      })
    ).id;
    console.log('phase: extras');
  }, 300000);

  afterAll(async () => {
    if (c) {
      await c.app.get(GraphService).execute('MATCH (n:DocCRMEntity) DETACH DELETE n');
      await closeTestApp(c);
    }
  });

  it('A1: /auth/me returns every active permission and ALL business scopes', async () => {
    const active = await c.dataSource
      .getRepository(PermissionEntity)
      .count({ where: { status: 'ACTIVE' } });
    const me = (await get('admin', 'auth/me').expect(200)).body.data;
    expect(me.roles.map((role: { code: string }) => role.code)).toContain('SYS_ADMIN');
    expect(me.permissions).toHaveLength(active);
    expect(me.permissions).toEqual(
      expect.arrayContaining([
        'system:user:read',
        'system:user:create',
        'system:user:update',
        'system:user:disable',
        'system:user:reset-password',
        'system:department:create',
        'system:role:update',
        'system:permission:read',
        'system:audit:read',
        'crm:customer:create',
        'crm:contact:update',
        'crm:lead:delete',
        'crm:opportunity:share',
        'crm:quote:create',
        'crm:contract:amend',
        'crm:contract:apply-amendment',
        'crm:payment:record',
        'crm:payment:reverse',
        'ops:delivery:accept',
        'ops:delivery:reassign',
        'ops:ticket:assign',
        'ops:ticket:close',
        'ops:success:execute',
        'approval:template:publish',
        'approval:approve',
        'ai:provider:manage',
        'ai:workspace:use',
        'graph:read',
        'graph:manage',
        'bi:overview:read',
      ]),
    );
    expect(me.dataScopes).toHaveLength(SYSTEM_ADMIN_DATA_SCOPE_SEEDS.length);
    expect(
      me.dataScopes.every(
        (scope: { scopeType: string; includeDescendants: boolean }) =>
          scope.scopeType === 'ALL' && !scope.includeDescendants,
      ),
    ).toBe(true);
  });

  it('A2: newly registered permissions are linked to SYS_ADMIN on sync and disabled ones are ignored', async () => {
    const permissions = c.dataSource.getRepository(PermissionEntity);
    const grants = c.dataSource.getRepository(RolePermissionEntity);
    const role = await c.dataSource
      .getRepository(RoleEntity)
      .findOneByOrFail({ code: 'SYS_ADMIN' });
    const added = await permissions.save({
      code: 'future:module:write',
      name: '未来模块写入',
      module: 'future',
      action: 'write',
      description: '权限自动同步测试',
      status: 'ACTIVE',
    });
    try {
      await c.rbacSeed.syncSystemAdminPermissions();
      expect(await grants.findOneBy({ roleId: role.id, permissionId: added.id })).toBeTruthy();
      expect((await get('admin', 'auth/me').expect(200)).body.data.permissions).toContain(
        'future:module:write',
      );
    } finally {
      await grants.delete({ permissionId: added.id });
      await permissions.delete({ id: added.id });
    }

    await c.dataSource.query(
      "UPDATE sys_permission SET status='DISABLED' WHERE code='crm:customer:read'",
    );
    try {
      const me = (await get('admin', 'auth/me').expect(200)).body.data;
      expect(me.permissions).not.toContain('crm:customer:read');
      await get('admin', 'customers').expect(403);
    } finally {
      await c.dataSource.query(
        "UPDATE sys_permission SET status='ACTIVE' WHERE code='crm:customer:read'",
      );
    }
    await get('admin', 'customers').expect(200);
  });

  it('A3: ordinary multi-role users never acquire SYS_ADMIN privileges', async () => {
    const me = (await get('multi', 'auth/me').expect(200)).body.data;
    expect(me.roles.map((role: { code: string }) => role.code).sort()).toEqual(['LEGAL', 'SALES']);
    expect(me.permissions).not.toContain('system:user:reset-password');
    expect(me.permissions).not.toContain('system:audit:read');
    expect(me.permissions).not.toContain('ops:delivery:reassign');
    expect(
      me.dataScopes.filter((scope: { scopeType: string }) => scope.scopeType === 'ALL'),
    ).toEqual([expect.objectContaining({ resourceCode: 'payment', action: 'read' })]);
    await get('multi', 'admin/users').expect(403);
    await get('plain', 'admin/users').expect(403);
  });

  it('A4: SYS_ADMIN can reset passwords through the independent permission', async () => {
    const target = await createTestUser(c, 'reset-target@admin-full.test', password);
    const nextPassword = 'Admin-Full-Reset-2026!';
    await post('admin', 'admin/users/' + target.id + '/reset-password', {
      newPassword: nextPassword,
    }).expect(200);
    await http()
      .post('/api/v1/auth/login')
      .send({ email: 'reset-target@admin-full.test', password: nextPassword })
      .expect(200);
  });

  it('B1: administrator reads every department and every business module', async () => {
    const rows = (await get('admin', 'customers?pageSize=100').expect(200)).body.data.items.map(
      (row: { id: string }) => row.id,
    );
    expect(rows).toEqual(
      expect.arrayContaining([
        sets.sales1.customer,
        sets.sales2.customer,
        extraCustomers.finance,
        extraCustomers.legal,
      ]),
    );
    const routes: Array<[string, string]> = [
      ['customers', sets.sales2.customer],
      ['contacts', sets.sales2.contact],
      ['leads', sets.sales2.lead],
      ['opportunities', sets.sales2.opportunity],
      ['tasks', sets.sales2.task],
      ['activities', sets.sales2.activity],
      ['quotes', sets.sales2.quote],
      ['contracts', sets.sales2.contract],
      ['payments/plans', sets.sales2.plan],
      ['delivery/projects', sets.sales2.delivery],
      ['service/tickets', sets.sales2.ticket],
      ['customer-success/plans', sets.sales2.success],
    ];
    for (const [route, id] of routes)
      expect((await get('admin', route + '/' + id).expect(200)).body.data.id).toBe(id);
    const dashboard = (await get('admin', 'reports/dashboard?perspective=ALL').expect(200)).body
      .data;
    expect(dashboard.perspective).toBe('ALL');
    expect(dashboard.customerCount).toBeGreaterThanOrEqual(4);
  });

  it('B2: administrator creates, updates and deletes records for another department', async () => {
    const created = await post('admin', 'customers', {
      name: '管理员跨部门新增客户',
      status: 'PROSPECT',
      ownerId: users.sales2,
    }).expect(201);
    expect(created.body.data.ownerId).toBe(users.sales2);
    await post('admin', 'contacts', {
      name: '管理员新增联系人',
      customerId: created.body.data.id,
      isPrimary: true,
      ownerId: users.sales2,
    }).expect(201);
    const updated = await patch('admin', 'customers/' + created.body.data.id, {
      name: '管理员跨部门更新客户',
    }).expect(200);
    expect(updated.body.data.name).toBe('管理员跨部门更新客户');
    await patch('admin', 'opportunities/' + sets.sales2.opportunity, {
      name: '管理员更新二部商机',
    }).expect(200);
    await remove('admin', 'customers/' + extraCustomers.standalone).expect(200);
    await get('admin', 'customers/' + extraCustomers.standalone).expect(404);
  });

  it('B3: administrator can complete finance, delivery and ticket writes across departments', async () => {
    const contract = await post('admin', 'contracts', {
      name: '管理员跨部门新建合同',
      customerId: sets.sales2.customer,
      amount: '300.00',
      currency: 'CNY',
      signDate: '2026-01-01',
      archiveReference: 'ADMIN-FULL-NEW-CONTRACT',
      ownerId: users.sales2,
    }).expect(201);
    await post('admin', 'contracts/' + contract.body.data.id + '/status', {
      status: 'SIGNED',
      signedConfirmed: true,
    }).expect(201);
    const plan = await post('admin', 'payments/plans', {
      contractId: contract.body.data.id,
      name: '管理员跨部门应收计划',
      amount: '50.00',
      dueDate: '2026-12-31',
      ownerId: users.sales2,
    }).expect(201);
    const receipt = await post('admin', 'payments/receipts', {
      planId: plan.body.data.id,
      amount: '20.00',
      receivedAt: new Date().toISOString(),
      reference: 'ADMIN-FULL-RECEIPT-' + randomUUID(),
      idempotencyKey: randomUUID(),
    }).expect(201);
    await post('admin', 'payments/receipts/' + receipt.body.data.id + '/reverse', {
      reason: '管理员跨部门回款冲销测试',
    }).expect(201);
    await post('admin', 'delivery/projects/' + sets.sales2.delivery + '/state', {
      expectedVersion: 1,
      status: 'ACTIVE',
      reason: '管理员推进二部交付',
    }).expect(201);
    const ticketResponse = await post('admin', 'service/tickets', {
      name: '管理员跨部门新建工单',
      description: '真实权限判断',
      customerId: sets.sales2.customer,
      contactId: sets.sales2.contact,
      contractId: sets.sales2.contract,
      deliveryId: sets.sales2.delivery,
      responseDueAt: new Date(Date.now() + 86400000).toISOString(),
      dueAt: new Date(Date.now() + 172800000).toISOString(),
    });
    if (ticketResponse.status !== 201)
      console.log('ticket create failed', ticketResponse.status, ticketResponse.body);
    expect(ticketResponse.status).toBe(201);
    const ticket = ticketResponse;
    await patch('admin', 'service/tickets/' + ticket.body.data.id, {
      name: '管理员跨部门更新工单',
      priority: 'HIGH',
      expectedVersion: 1,
      reason: '管理员更新工单',
    }).expect(200);
  });

  it('C1: ordinary roles keep their original department and module isolation', async () => {
    await get('sales1', 'customers/' + sets.sales2.customer).expect(404);
    await patch('sales1', 'customers/' + sets.sales2.customer, {
      name: '越权修改二部客户',
    }).expect(403);
    await get('sales1', 'contracts/' + sets.sales2.contract).expect(404);
    await patch('legal', 'customers/' + sets.sales1.customer, {
      name: '法务越权修改客户',
    }).expect(403);
    await get('finance', 'service/tickets').expect(403);
    await get('finance', 'customers').expect(200);
    await get('sales1', 'customers').expect(200);
    expect((await get('sales1', 'customers?pageSize=100').expect(200)).body.data.items).toHaveLength(
      1,
    );
  });

  it('D1: administrator selects assignees and shares records company-wide', async () => {
    let started = Date.now();
    const owners = (await get('admin', 'crm/owners?resource=customer&action=update').expect(200))
      .body.data.items.map((row: { id: string }) => row.id);
    console.log('owners ms', Date.now() - started);
    expect(owners).toEqual(expect.arrayContaining([users.sales1, users.sales2, users.finance, users.legal]));

    started = Date.now();
    const ticketAssignees = (
      await get('admin', 'service/tickets/' + sets.sales2.ticket + '/assignees').expect(200)
    ).body.data.items.map((row: { id: string }) => row.id);
    console.log('ticket assignees ms', Date.now() - started);
    expect(ticketAssignees).toContain(users.admin);
    expect(ticketAssignees).toContain(users.sales2);
    await post('admin', 'service/tickets/' + sets.sales2.ticket + '/assign', {
      ownerId: users.admin,
      expectedVersion: 1,
      reason: '管理员跨部门指派工单',
    }).expect(201);

    started = Date.now();
    const deliveryAssignees = (
      await get('admin', 'delivery/projects/' + sets.sales2.delivery + '/assignees').expect(200)
    ).body.data.items.map((row: { id: string }) => row.id);
    console.log('delivery assignees ms', Date.now() - started);
    expect(deliveryAssignees).toContain(users.admin);
    const project = (await get('admin', 'delivery/projects/' + sets.sales2.delivery).expect(200))
      .body.data;
    await post('admin', 'delivery/projects/' + sets.sales2.delivery + '/reassign', {
      ownerId: users.admin,
      departmentId: departments.sales2,
      expectedVersion: project.version,
      reason: '管理员跨部门改派交付负责人',
    }).expect(201);

    await post('admin', 'customers/' + sets.sales2.customer + '/shares', {
      userId: users.legal,
      action: 'read',
    }).expect(201);
    await get('legal', 'customers/' + sets.sales2.customer).expect(200);
    await post('admin', 'contracts/' + sets.sales2.contract + '/shares', {
      userId: users.finance,
      action: 'read',
    }).expect(201);
    await get('finance', 'contracts/' + sets.sales2.contract).expect(200);
  });

  it('D2: administrator reaches AI configuration, knowledge graph and approval management', async () => {
    await get('admin', 'ai/providers').expect(200);
    await get('sales1', 'ai/providers').expect(403);
    await get('admin', 'graph/status').expect(200);
    await get('sales1', 'graph/status').expect(403);

    const template = await post('admin', 'approvals/templates', {
      name: '全权管理员审批模板',
      description: '真实权限判断',
      businessType: 'quote',
      nodes: [
        {
          name: '管理员审核',
          approverType: 'USER',
          approverIds: [users.admin],
          rule: 'ANY',
        },
      ],
    }).expect(201);
    await post('admin', 'approvals/templates/' + template.body.data.id + '/publish', {}).expect(
      201,
    );
    expect(
      (await get('admin', 'approvals/templates?pageSize=100').expect(200)).body.data.items.some(
        (row: { id: string }) => row.id === template.body.data.id,
      ),
    ).toBe(true);
    await get('sales1', 'approvals/templates').expect(403);
    const me = (await get('sales1', 'auth/me').expect(200)).body.data;
    expect(me.permissions).not.toContain('approval:template:publish');
  });
});
