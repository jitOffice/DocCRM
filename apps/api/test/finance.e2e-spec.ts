import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createTestApp, closeTestApp, createTestUser, type TestContext } from './test-app';
import { seedCrm } from '../src/database/seeds/seed-crm';
import { seedFinance } from '../src/database/seeds/seed-finance';
import { RoleEntity } from '../src/database/entities/role.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { OperationLogEntity } from '../src/database/entities/operation-log.entity';
import { DataShareEntity } from '../src/database/entities/data-share.entity';

describe('Finance / real MySQL authorization, revisions and reconciliation', () => {
  let c: TestContext,
    sales: string,
    admin: string,
    finance: string,
    other: string,
    financeId: string,
    otherId: string;
  let customerId: string,
    quoteId: string,
    contractId: string,
    planId: string,
    secondPlanId: string,
    firstReceipt: string,
    shareId: string;
  const password = 'Finance-Test-Only-2026!';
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
    patch: (p: string, b: object) =>
      request(c.app.getHttpServer())
        .patch('/api/v1/' + p)
        .auth(token, { type: 'bearer' })
        .send(b),
    delete: (p: string) =>
      request(c.app.getHttpServer())
        .delete('/api/v1/' + p)
        .auth(token, { type: 'bearer' }),
  });
  const lines = [
    { name: '服务A', quantity: '1', unitPrice: '0.10' },
    { name: '服务B', quantity: '1', unitPrice: '0.20' },
  ];
  beforeAll(async () => {
    c = await createTestApp();
    await c.rbacSeed.seedDefaults();
    await seedCrm(c.dataSource);
    await seedFinance(c.dataSource);
    const tokens: Record<string, string> = {};
    for (const [name, roleCode] of [
      ['sales', 'SALES'],
      ['admin', 'SYS_ADMIN'],
      ['finance', ''],
      ['other', ''],
    ]) {
      const user = await createTestUser(c, name + '@finance.test', password);
      if (name === 'finance') financeId = user.id;
      if (name === 'other') otherId = user.id;
      if (roleCode) {
        const role = await c.dataSource
          .getRepository(RoleEntity)
          .findOneByOrFail({ code: roleCode });
        await c.dataSource
          .getRepository(UserRoleEntity)
          .insert({ userId: user.id, roleId: role.id });
      }
      tokens[name] = (
        await request(c.app.getHttpServer())
          .post('/api/v1/auth/login')
          .send({ email: name + '@finance.test', password })
          .expect(200)
      ).body.data.accessToken;
    }
    sales = tokens.sales;
    admin = tokens.admin;
    finance = tokens.finance;
    other = tokens.other;
  }, 90000);
  afterAll(async () => {
    if (c) await closeTestApp(c);
  });
  it('requires explicit finance assignment for ordinary finance users while SYS_ADMIN keeps full access', async () => {
    await api(finance).get('payments/plans').expect(403);
    await api(sales).post('payments/plans', {}).expect(403);
    await api(admin).get('payments/plans').expect(200);
    const role = await c.dataSource.getRepository(RoleEntity).findOneByOrFail({ code: 'FINANCE' });
    for (const id of [financeId, otherId])
      await api(admin)
        .post('admin/users/' + id + '/roles', { roleIds: [role.id] })
        .expect(200);
    expect((await api(finance).get('payments/plans').expect(200)).body.data.total).toBe(0);
    const assigned = await c.dataSource
      .getRepository(UserRoleEntity)
      .findOneByOrFail({ userId: financeId, roleId: role.id });
    expect(assigned.assignedBy).toBeTruthy();
    await api(admin).get('contracts').expect(200);
  });
  it('calculates exact cents server-side and preserves immutable quote versions', async () => {
    customerId = (
      await api(sales)
        .post('customers', { name: '财务集成测试客户', status: 'PROSPECT' })
        .expect(201)
    ).body.data.id;
    const quote = (
      await api(sales)
        .post('quotes', { name: '报价测试', customerId, items: lines, validUntil: '2099-12-31' })
        .expect(201)
    ).body.data;
    quoteId = quote.id;
    expect(quote.totalAmount).toBe('0.30');
    const history = (
      await api(sales)
        .get('quotes/' + quoteId + '/history')
        .expect(200)
    ).body.data;
    expect(history.total).toBe(1);
    await api(finance)
      .get('quotes/' + quoteId + '/history')
      .expect(403);
    expect(quote.version).toBe(1);
    await api(sales)
      .post('quotes', { name: '伪造金额', customerId, items: lines, totalAmount: '0.01' })
      .expect(400);
    await api(sales)
      .post('quotes', {
        name: '不合法精度',
        customerId,
        items: [{ name: 'A', quantity: '1', unitPrice: '0.001' }],
      })
      .expect(400);
    await api(sales)
      .post('quotes/' + quoteId + '/status', { status: 'SENT' })
      .expect(201);
    await api(sales)
      .post('quotes/' + quoteId + '/status', { status: 'ACCEPTED' })
      .expect(201);
    const contract = (
      await api(sales)
        .post('contracts', {
          name: '合同测试',
          customerId,
          quoteId,
          signDate: '2026-01-01',
          archiveReference: '测试原件编号-001',
        })
        .expect(201)
    ).body.data;
    contractId = contract.id;
    expect(contract.amount).toBe('0.30');
    expect(contract.quoteRevisionId).toBeTruthy();
    await api(sales)
      .patch('quotes/' + quoteId, {
        expectedVersion: 1,
        items: [{ name: '新版', quantity: '1', unitPrice: '0.40' }],
      })
      .expect(200);
    await api(sales)
      .patch('quotes/' + quoteId, { expectedVersion: 1, name: '过时编辑' })
      .expect(409);
    const versions = (
      await api(sales)
        .get('quotes/' + quoteId + '/versions')
        .expect(200)
    ).body.data.items;
    expect(versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
    expect(versions[1].snapshot.totalAmount).toBe('0.30');
    expect(
      (
        await api(sales)
          .get('contracts/' + contractId)
          .expect(200)
      ).body.data.amount,
    ).toBe('0.30');
  });
  it('requires human confirmation for offline signature registration and denies locked content edits', async () => {
    await api(sales)
      .post('contracts/' + contractId + '/status', { status: 'SIGNED' })
      .expect(400);
    await api(sales)
      .post('contracts/' + contractId + '/status', { status: 'SIGNED', signedConfirmed: true })
      .expect(201);
    await api(sales)
      .patch('contracts/' + contractId, { expectedVersion: 1, name: '非法变更' })
      .expect(409);
  });
  it('a contract share exposes only that contract without exposing its customer; revocation immediately blocks access', async () => {
    await api(finance)
      .post('payments/plans', { name: '一期', contractId, amount: '0.20', dueDate: '2026-01-01' })
      .expect(403);
    shareId = (
      await api(sales)
        .post('contracts/' + contractId + '/shares', { userId: financeId, action: 'read' })
        .expect(201)
    ).body.data.id;
    const sharedContracts = (await api(finance).get('contracts').expect(200)).body.data;
    expect(sharedContracts.total).toBe(1);
    expect(sharedContracts.items.map((row: { id: string }) => row.id)).toContain(contractId);
    for (const suffix of ['', '/history', '/versions'])
      await api(finance).get('contracts/' + contractId + suffix).expect(200);
    // Sharing a contract must not silently grant access to its customer or payment creation.
    await api(finance).get('customers/' + customerId).expect(404);
    await api(finance)
      .post('payments/plans', { name: '一期', contractId, amount: '0.20', dueDate: '2026-01-01' })
      .expect(404);
    await api(sales)
      .post('customers/' + customerId + '/shares', { userId: financeId, action: 'read' })
      .expect(201);
    expect((await api(finance).get('contracts').expect(200)).body.data.total).toBe(1);
    planId = (
      await api(finance)
        .post('payments/plans', { name: '一期', contractId, amount: '0.20', dueDate: '2026-01-01' })
        .expect(201)
    ).body.data.id;
    await api(sales)
      .delete('contracts/' + contractId + '/shares/' + shareId)
      .expect(200);
    await api(finance)
      .post('payments/receipts', {
        planId,
        amount: '0.10',
        reference: 'blocked',
        idempotencyKey: randomUUID(),
        receivedAt: new Date().toISOString(),
      })
      .expect(404);
    shareId = (
      await api(sales)
        .post('contracts/' + contractId + '/shares', { userId: financeId, action: 'read' })
        .expect(201)
    ).body.data.id;
    const plan = (
      await api(finance)
        .get('payments/plans/' + planId)
        .expect(200)
    ).body.data;
    expect(plan.remainingAmount).toBe('0.20');
    expect(plan.displayStatus).toBe('OVERDUE');
  });
  it('caps total plans at signed contract amount and preserves SELF isolation', async () => {
    await api(finance)
      .post('payments/plans', { name: '超额', contractId, amount: '0.11', dueDate: '2099-01-01' })
      .expect(400);
    secondPlanId = (
      await api(finance)
        .post('payments/plans', { name: '二期', contractId, amount: '0.10', dueDate: '2099-01-01' })
        .expect(201)
    ).body.data.id;
    for (const path of ['customers/' + customerId, 'contracts/' + contractId])
      await api(sales)
        .post(path + '/shares', { userId: otherId, action: 'read' })
        .expect(201);
    expect((await api(other).get('payments/plans').expect(200)).body.data.total).toBe(0);
    await api(other)
      .get('payments/plans/' + planId)
      .expect(404);
    await api(other)
      .get('payments/plans/' + planId + '/history')
      .expect(404);
    await api(other)
      .post('payments/receipts', {
        planId,
        amount: '0.10',
        reference: 'other',
        idempotencyKey: randomUUID(),
        receivedAt: new Date().toISOString(),
      })
      .expect(403);
  });
  it('makes retries idempotent, rejects duplicate bank reference, and serializes concurrent receipts', async () => {
    const body = {
      planId,
      amount: '0.10',
      reference: 'bank-proof-001',
      idempotencyKey: randomUUID(),
      receivedAt: new Date().toISOString(),
      note: '不应出现在审计明文的备注',
    };
    const receipt = (await api(finance).post('payments/receipts', body).expect(201)).body.data;
    firstReceipt = receipt.id;
    expect((await api(finance).post('payments/receipts', body).expect(201)).body.data.id).toBe(
      receipt.id,
    );
    await api(finance)
      .post('payments/receipts', { ...body, note: '不同请求正文' })
      .expect(409);
    await api(finance)
      .post('payments/receipts', { ...body, idempotencyKey: randomUUID() })
      .expect(409);
    const concurrent = await Promise.all(
      [1, 2].map((n) =>
        api(finance).post('payments/receipts', {
          ...body,
          reference: 'concurrent-' + n,
          idempotencyKey: randomUUID(),
        }),
      ),
    );
    expect(concurrent.map((r) => r.status).sort()).toEqual([201, 400]);
    const plan = (
      await api(finance)
        .get('payments/plans/' + planId)
        .expect(200)
    ).body.data;
    expect(plan.receivedAmount).toBe('0.20');
    expect(plan.remainingAmount).toBe('0.00');
    await api(finance)
      .post('payments/plans/' + planId + '/cancel', { reason: '错误取消' })
      .expect(409);
    const logs = await c.dataSource
      .getRepository(OperationLogEntity)
      .findBy({ resourceId: firstReceipt });
    expect(JSON.stringify(logs)).not.toContain(body.note);
    expect(JSON.stringify(logs)).not.toContain(body.reference);
    expect(JSON.stringify(logs)).toContain('referenceHash');
  });
  it('preserves reversed receipts and prevents double subtraction; corrected bank reference can be reused', async () => {
    await api(finance)
      .post('payments/receipts/' + firstReceipt + '/reverse', { reason: '凭证登记金额需更正' })
      .expect(201);
    await api(finance)
      .post('payments/receipts/' + firstReceipt + '/reverse', { reason: '重复请求' })
      .expect(201);
    expect(
      (
        await api(finance)
          .get('payments/plans/' + planId)
          .expect(200)
      ).body.data.receivedAmount,
    ).toBe('0.10');
    await api(finance)
      .post('payments/receipts', {
        planId,
        amount: '0.10',
        reference: 'bank-proof-001',
        idempotencyKey: randomUUID(),
        receivedAt: new Date().toISOString(),
      })
      .expect(201);
    const history = (
      await api(finance)
        .get('payments/receipts?planId=' + planId)
        .expect(200)
    ).body.data.items;
    expect(history.find((r: { id: string }) => r.id === firstReceipt).reversedAt).toBeTruthy();
    await api(sales)
      .post('contracts/' + contractId + '/status', { status: 'COMPLETED' })
      .expect(400);
    await api(sales)
      .post('contracts/' + contractId + '/status', { status: 'VOID', reason: '有计划禁止作废' })
      .expect(400);
    await api(finance)
      .post('payments/receipts', {
        planId: secondPlanId,
        amount: '0.10',
        reference: 'final-proof',
        idempotencyKey: randomUUID(),
        receivedAt: new Date().toISOString(),
      })
      .expect(201);
    await api(sales)
      .post('contracts/' + contractId + '/status', { status: 'COMPLETED' })
      .expect(201);
    await api(finance)
      .post('payments/receipts/' + firstReceipt + '/reverse', { reason: '结清后需变更流程' })
      .expect(409);
  });
  it('keeps shared contract read-only and blocks history, versions, plans and receipts after revocation', async () => {
    expect((await api(finance).get('contracts/' + contractId).expect(200)).body.data.id).toBe(
      contractId,
    );
    await api(finance).get('contracts/' + contractId + '/history').expect(200);
    await api(finance).get('contracts/' + contractId + '/versions').expect(200);
    await api(finance).get('quotes/' + quoteId).expect(403);
    await api(finance)
      .patch('contracts/' + contractId, { expectedVersion: 1, name: '越权编辑' })
      .expect(403);
    await api(finance).delete('contracts/' + contractId).expect(403);
    await api(finance).post('contracts/' + contractId + '/status', { status: 'SIGNED' }).expect(403);
    const share = await c.dataSource.getRepository(DataShareEntity).findOneByOrFail({
      resourceCode: 'contract',
      resourceId: contractId,
      granteeId: financeId,
    });
    await c.dataSource.getRepository(DataShareEntity).delete({ id: share.id });
    expect(
      await c.dataSource.getRepository(DataShareEntity).countBy({
        resourceCode: 'contract',
        resourceId: contractId,
        granteeId: financeId,
      }),
    ).toBe(0);
    await api(finance).get('contracts/' + contractId).expect(404);
    await api(finance).get('contracts/' + contractId + '/history').expect(404);
    await api(finance).get('contracts/' + contractId + '/versions').expect(404);
    await api(finance).get('payments/plans/' + planId).expect(404);
    await api(finance).get('payments/plans/' + planId + '/history').expect(404);
    await api(finance)
      .post('payments/receipts', {
        planId,
        amount: '0.01',
        reference: 'revoked-share',
        idempotencyKey: randomUUID(),
        receivedAt: new Date().toISOString(),
      })
      .expect(404);
  });
});
