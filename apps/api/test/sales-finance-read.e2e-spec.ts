import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createTestApp, closeTestApp, createTestUser, type TestContext } from './test-app';
import { seedCrm } from '../src/database/seeds/seed-crm';
import { seedFinance } from '../src/database/seeds/seed-finance';
import { DepartmentEntity } from '../src/database/entities/department.entity';
import { RoleEntity } from '../src/database/entities/role.entity';
import { UserEntity } from '../src/database/entities/user.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { DataShareEntity } from '../src/database/entities/data-share.entity';

describe('Sales and sales manager finance read authorization', () => {
  let c: TestContext;
  const password = 'Sales-Finance-Read-2026!';
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const departments: Record<string, string> = {};
  const records: Record<
    string,
    { customerId: string; contractId: string; planId: string; receiptId: string }
  > = {};

  const api = (who: string) => ({
    get: (path: string) =>
      request(c.app.getHttpServer())
        .get('/api/v1/' + path)
        .auth(tokens[who], { type: 'bearer' }),
    post: (path: string, body: object) =>
      request(c.app.getHttpServer())
        .post('/api/v1/' + path)
        .auth(tokens[who], { type: 'bearer' })
        .send(body),
    patch: (path: string, body: object) =>
      request(c.app.getHttpServer())
        .patch('/api/v1/' + path)
        .auth(tokens[who], { type: 'bearer' })
        .send(body),
  });

  const department = async (code: string, name: string) =>
    (
      await c.dataSource
        .getRepository(DepartmentEntity)
        .save({ code, name, type: 'DEPARTMENT', status: 'ACTIVE' })
    ).id;

  const member = async (who: string, roleCode: string, departmentId: string) => {
    const user = await createTestUser(c, who + '@sales-finance.test', password, who);
    ids[who] = user.id;
    await c.dataSource
      .getRepository(UserEntity)
      .update(user.id, { primaryDepartmentId: departmentId });
    const role = await c.dataSource.getRepository(RoleEntity).findOneByOrFail({ code: roleCode });
    await c.dataSource.getRepository(UserRoleEntity).insert({ userId: user.id, roleId: role.id });
    tokens[who] = (
      await request(c.app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: user.email, password })
        .expect(200)
    ).body.data.accessToken;
  };

  const contractWithFinance = async (
    who: string,
    key: string,
    amount: string,
    received: string,
  ) => {
    const customer = await api(who)
      .post('customers', { name: key + '客户', status: 'PROSPECT' })
      .expect(201);
    const customerId = customer.body.data.id;
    const contract = await api(who)
      .post('contracts', {
        name: key + '合同',
        customerId,
        amount,
        signDate: '2026-01-01',
        archiveReference: key + '-ARCHIVE',
      })
      .expect(201);
    const contractId = contract.body.data.id;
    await api(who)
      .post('contracts/' + contractId + '/status', { status: 'SIGNED', signedConfirmed: true })
      .expect(201);
    const plan = await api('admin')
      .post('payments/plans', {
        contractId,
        ownerId: ids[who],
        name: key + '应收',
        amount,
        dueDate: '2020-01-01',
      })
      .expect(201);
    const planId = plan.body.data.id;
    const receipt = await api('admin')
      .post('payments/receipts', {
        planId,
        amount: received,
        reference: key + '-BANK-' + randomUUID(),
        idempotencyKey: randomUUID(),
        receivedAt: new Date().toISOString(),
      })
      .expect(201);
    records[key] = { customerId, contractId, planId, receiptId: receipt.body.data.id };
  };

  beforeAll(async () => {
    c = await createTestApp();
    await c.rbacSeed.seedDefaults();
    await seedCrm(c.dataSource);
    await seedFinance(c.dataSource);
    departments.a = await department('E2E_DEPT_A', 'E2E 销售一部');
    departments.b = await department('E2E_DEPT_B', 'E2E 销售二部');
    await member('salesA', 'SALES', departments.a);
    await member('salesOther', 'SALES', departments.a);
    await member('salesB', 'SALES', departments.b);
    await member('managerA', 'SALES_MANAGER', departments.a);
    await member('managerB', 'SALES_MANAGER', departments.b);
    await member('finance', 'FINANCE', departments.a);
    await member('admin', 'SYS_ADMIN', departments.a);
    await contractWithFinance('salesA', 'A', '100.00', '40.00');
    await contractWithFinance('salesOther', 'OTHER', '50.00', '10.00');
    await contractWithFinance('salesB', 'B', '30.00', '5.00');
  }, 120000);

  afterAll(async () => {
    if (c) await closeTestApp(c);
  });

  it('lets a salesperson read plans, receipts, balances and history only for their own contracts', async () => {
    const plans = (await api('salesA').get('payments/plans').expect(200)).body.data;
    expect(plans.total).toBe(1);
    expect(plans.items.map((row: { id: string }) => row.id)).toEqual([records.A.planId]);

    const plan = (
      await api('salesA')
        .get('payments/plans/' + records.A.planId)
        .expect(200)
    ).body.data;
    expect(plan.remainingAmount).toBe('60.00');
    expect(plan.displayStatus).toBe('OVERDUE');
    expect(
      (
        await api('salesA')
          .get('payments/plans/' + records.A.planId + '/history')
          .expect(200)
      ).body.data.total,
    ).toBeGreaterThan(0);

    const receipts = (await api('salesA').get('payments/receipts').expect(200)).body.data;
    expect(receipts.total).toBe(1);
    expect(receipts.items[0].id).toBe(records.A.receiptId);

    const overview = (await api('salesA').get('business-overview?businessType=payment').expect(200))
      .body.data.sections.payment;
    expect(overview.authorized).toBe(true);
    expect(overview.totalVisible).toBe(1);
    expect(overview.current.count).toBe(1);
    expect(overview.current.amounts).toEqual([{ currency: 'CNY', amount: '100.00' }]);
    expect(overview.current.balances).toEqual([
      { currency: 'CNY', outstanding: '60.00', overdue: '60.00' },
    ]);

    const receiptCard = (
      await api('salesA').get('business-overview?businessType=receipt').expect(200)
    ).body.data.sections.receipt;
    expect(receiptCard.authorized).toBe(true);
    expect(receiptCard.totalVisible).toBe(1);
    expect(receiptCard.current.amounts).toEqual([{ currency: 'CNY', amount: '40.00' }]);
  });

  it('keeps same-department salespeople isolated and blocks direct, history, filter and aggregate access', async () => {
    expect((await api('salesOther').get('payments/plans').expect(200)).body.data.total).toBe(1);
    await api('salesA')
      .get('payments/plans/' + records.OTHER.planId)
      .expect(404);
    await api('salesA')
      .get('payments/plans/' + records.OTHER.planId + '/history')
      .expect(404);
    expect(
      (
        await api('salesA')
          .get('payments/plans?contractId=' + records.OTHER.contractId)
          .expect(200)
      ).body.data.total,
    ).toBe(0);
    expect(
      (
        await api('salesA')
          .get('payments/receipts?contractId=' + records.OTHER.contractId)
          .expect(200)
      ).body.data.total,
    ).toBe(0);
    await api('salesA')
      .get('business-overview/records/payment?customerId=' + records.OTHER.customerId)
      .expect(404);
    const tampered = (
      await api('salesA')
        .get('business-overview?businessType=payment&departmentId=' + departments.b)
        .expect(200)
    ).body.data.sections.payment;
    expect(tampered.totalVisible).toBe(0);
    expect(tampered.current.count).toBe(0);
    expect(tampered.current.amounts ?? []).toEqual([]);
  });

  it('lets a sales manager read department contracts while blocking other departments', async () => {
    const plans = (await api('managerA').get('payments/plans').expect(200)).body.data;
    expect(plans.total).toBe(2);
    expect(new Set(plans.items.map((row: { id: string }) => row.id))).toEqual(
      new Set([records.A.planId, records.OTHER.planId]),
    );
    await api('managerA')
      .get('payments/plans/' + records.B.planId)
      .expect(404);
    await api('managerA')
      .get('payments/plans/' + records.B.planId + '/history')
      .expect(404);
    expect((await api('managerA').get('payments/receipts').expect(200)).body.data.total).toBe(2);

    const overview = (
      await api('managerA').get('business-overview?businessType=payment').expect(200)
    ).body.data.sections.payment;
    expect(overview.authorized).toBe(true);
    expect(overview.totalVisible).toBe(2);
    expect(overview.current.amounts).toEqual([{ currency: 'CNY', amount: '150.00' }]);
    expect(overview.current.balances).toEqual([
      { currency: 'CNY', outstanding: '100.00', overdue: '100.00' },
    ]);

    expect((await api('managerB').get('payments/plans').expect(200)).body.data.total).toBe(1);
    await api('managerB')
      .get('payments/plans/' + records.A.planId)
      .expect(404);
    expect(
      (
        await api('managerB')
          .get('business-overview?businessType=payment&departmentId=' + departments.a)
          .expect(200)
      ).body.data.sections.payment.totalVisible,
    ).toBe(0);
  });

  it('never grants salespeople or managers financial write operations', async () => {
    for (const who of ['salesA', 'managerA']) {
      await api(who)
        .post('payments/plans', {
          contractId: records.A.contractId,
          name: '越权计划',
          amount: '1.00',
          dueDate: '2026-12-31',
        })
        .expect(403);
      await api(who)
        .patch('payments/plans/' + records.A.planId, { expectedVersion: 1, name: '越权修改' })
        .expect(403);
      await api(who)
        .post('payments/receipts', {
          planId: records.A.planId,
          amount: '1.00',
          reference: 'forbidden-' + randomUUID(),
          idempotencyKey: randomUUID(),
          receivedAt: new Date().toISOString(),
        })
        .expect(403);
      await api(who)
        .post('payments/receipts/' + records.A.receiptId + '/reverse', { reason: '越权冲销' })
        .expect(403);
    }
  });

  it('preserves finance permissions and its original self data scope', async () => {
    for (const code of [
      'crm:payment:read',
      'crm:payment:create',
      'crm:payment:update',
      'crm:payment:record',
      'crm:payment:reverse',
    ])
      expect(await c.permissions.hasPermission(ids.finance, code)).toBe(true);
    expect((await c.dataScopes.getEffectiveScope(ids.finance, 'payment', 'read'))?.scopeType).toBe(
      'SELF',
    );
    expect((await api('finance').get('payments/plans').expect(200)).body.data.total).toBe(0);
    await api('finance')
      .get('payments/plans/' + records.A.planId)
      .expect(404);
    await api('finance')
      .post('payments/plans', {
        contractId: records.A.contractId,
        name: '财务未授权合同',
        amount: '1.00',
        dueDate: '2026-12-31',
      })
      .expect(403);
  });
  it('transfers a draft contract with minimal customer authorization and notifies the receiver', async () => {
    const customer = await api('salesA')
      .post('customers', { name: '转交合同客户', status: 'PROSPECT' })
      .expect(201);
    const contract = await api('salesA')
      .post('contracts', {
        name: '转交合同',
        customerId: customer.body.data.id,
        amount: '1000.00',
        signDate: '2026-01-01',
        archiveReference: 'TRANSFER-ARCHIVE',
      })
      .expect(201);
    const contractId = contract.body.data.id as string;
    const moved = await api('managerA')
      .patch('contracts/' + contractId, {
        ownerId: ids.salesOther,
        expectedVersion: contract.body.data.version,
      })
      .expect(200);
    expect(moved.body.data.ownerId).toBe(ids.salesOther);
    expect(moved.body.data.departmentId).toBe(departments.a);
    await api('salesOther')
      .get('contracts/' + contractId)
      .expect(200);

    const shares = await c.dataSource.getRepository(DataShareEntity).find({
      where: {
        source: 'OWNER_ASSIGNMENT',
        sourceResourceCode: 'contract',
        sourceResourceId: contractId,
      },
    });
    expect(shares.map((share) => share.resourceCode)).toEqual(['customer']);
    expect(shares[0].granteeId).toBe(ids.salesOther);

    const notices = (await c.dataSource.query(
      "SELECT title FROM sys_notification WHERE recipient_id=? AND resource_id=? AND kind='ASSIGNED'",
      [ids.salesOther, contractId],
    )) as Array<{ title: string }>;
    expect(notices).toHaveLength(1);
    expect(notices[0].title).toContain('合同');
  });
});
