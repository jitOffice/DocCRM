import { JitwordSessionEntity } from '../src/jitword/jitword-session.entity';
import { JitwordSessionService } from '../src/jitword/jitword-session.service';
import { ContractEntity } from '../src/finance/entities/contract.entity';
import { BusinessInsightsService } from '../src/ai/business-insights.service';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { writeFile, mkdir, stat, utimes, rm, rmdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { getQueueToken } from '@nestjs/bull';
import type { Queue } from 'bull';
import { createTestApp, closeTestApp, createTestUser, type TestContext } from './test-app';
import { seedCrm } from '../src/database/seeds/seed-crm';
import { seedFinance } from '../src/database/seeds/seed-finance';
import { UserEntity } from '../src/database/entities/user.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { RoleEntity } from '../src/database/entities/role.entity';
import { RolePermissionEntity } from '../src/database/entities/role-permission.entity';
import { RoleDataScopeEntity } from '../src/database/entities/role-data-scope.entity';
import { DepartmentEntity } from '../src/database/entities/department.entity';
import { DepartmentMemberEntity } from '../src/database/entities/department-member.entity';
import { PermissionEntity } from '../src/database/entities/permission.entity';
import { OperationLogEntity } from '../src/database/entities/operation-log.entity';
import { ServiceTicketAttachmentEntity as Attachment } from '../src/operations/ticket.entity';
import { TicketAttachmentsService } from '../src/operations/ticket-attachments.service';
import { DocumentBindingsService } from '../src/documents/document-bindings.service';

describe('M6 final real SQL paging, cleanup, renewal and collaborative authorization', () => {
  let c: TestContext,
    owner: string,
    token: string,
    dept: string,
    team: string,
    role: string,
    customer: string,
    contract: string,
    ticket: string,
    project: string;
  const candidates: string[] = [];
  const api = (method: 'get' | 'post', url: string, body?: object) =>
    request(c.app.getHttpServer())
      [method]('/api/v1/' + url)
      .auth(token, { type: 'bearer' })
      .send(body);
  const post = async (url: string, body: object) =>
    (await api('post', url, body).expect(201)).body.data;
  beforeAll(async () => {
    c = await createTestApp();
    await c.rbacSeed.seedDefaults();
    await seedCrm(c.dataSource);
    await seedFinance(c.dataSource);
    const d = await c.dataSource
      .getRepository(DepartmentEntity)
      .save({ name: '规模验证部门', code: 'FINAL_DEPT', type: 'DEPARTMENT', status: 'ACTIVE' });
    dept = d.id;
    team = (
      await c.dataSource.getRepository(DepartmentEntity).save({
        name: '规模团队',
        code: 'FINAL_TEAM',
        parentId: dept,
        type: 'TEAM',
        status: 'ACTIVE',
      })
    ).id;
    role = (
      await c.dataSource
        .getRepository(RoleEntity)
        .save({ code: 'FINAL_ALL', name: '隔离测试全业务授权', status: 'ACTIVE', isSystem: false })
    ).id;
    const permissions = await c.dataSource.getRepository(PermissionEntity).find();
    await c.dataSource
      .getRepository(RolePermissionEntity)
      .insert(permissions.map((p) => ({ roleId: role, permissionId: p.id })));
    for (const resourceCode of [
      'customer',
      'contact',
      'contract',
      'delivery',
      'ticket',
      'success',
      'task',
      'opportunity',
    ])
      for (const action of [
        'read',
        'create',
        'update',
        'assign',
        'accept',
        'close',
        'feedback',
        'execute',
      ])
        await c.dataSource.getRepository(RoleDataScopeEntity).insert({
          roleId: role,
          resourceCode,
          action,
          scopeType: 'ALL',
          includeDescendants: false,
        });
    const user = await createTestUser(
      c,
      'final-owner@test.invalid',
      'Final-Synthetic-2026!',
      '规模管理员',
    );
    owner = user.id;
    await c.dataSource.getRepository(UserEntity).update(owner, { primaryDepartmentId: dept });
    await c.dataSource.getRepository(UserRoleEntity).insert({ userId: owner, roleId: role });
    token = (
      await request(c.app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: user.email, password: 'Final-Synthetic-2026!' })
        .expect(200)
    ).body.data.accessToken;
    const base = await c.dataSource.getRepository(UserEntity).findOneByOrFail({ id: owner });
    for (let i = 0; i < 155; i++) {
      const id = randomUUID();
      candidates.push(id);
      await c.dataSource.getRepository(UserEntity).insert({
        id,
        username: 'candidate' + i,
        email: `candidate${i}@test.invalid`,
        passwordHash: base.passwordHash,
        displayName: '分页候选' + String(i).padStart(3, '0'),
        primaryDepartmentId: dept,
        status: 'ACTIVE',
      });
      await c.dataSource.getRepository(UserRoleEntity).insert({ userId: id, roleId: role });
    }
    await c.dataSource
      .getRepository(DepartmentMemberEntity)
      .insert({ userId: candidates[154], departmentId: team });
    customer = (await post('customers', { name: '规模隔离客户' })).id;
    contract = (
      await post('contracts', {
        name: '规模签署合同',
        customerId: customer,
        amount: '100.00',
        signDate: '2026-01-01',
        archiveReference: 'FINAL-TEST',
      })
    ).id;
    await post('contracts/' + contract + '/status', { status: 'SIGNED', signedConfirmed: true });
    ticket = (
      await post('service/tickets', {
        name: '规模工单',
        description: '真实隔离数据库测试',
        customerId: customer,
        contractId: contract,
        responseDueAt: '2099-01-01T00:00:00Z',
        dueAt: '2099-01-02T00:00:00Z',
      })
    ).id;
    project = (
      await post('delivery/projects', {
        name: '规模交付',
        contractId: contract,
        startDate: '2026-01-01',
        dueDate: '2099-01-01',
      })
    ).id;
  }, 120000);
  afterAll(async () => {
    if (c) await closeTestApp(c);
  });
  it('pages and searches 155 authorized ticket recipients after permission filtering, with accurate totals', async () => {
    const url = 'service/tickets/' + ticket + '/assignees';
    const a = (await api('get', url + '?q=分页候选&pageSize=20&page=8').expect(200)).body.data;
    expect(a.total).toBe(155);
    expect(a.items).toHaveLength(15);
    expect(a.items[14].id).toBe(candidates[154]);
    const searched = (await api('get', url + '?q=分页候选154&pageSize=1').expect(200)).body.data;
    expect(searched.total).toBe(1);
    expect(searched.items[0].id).toBe(candidates[154]);
    const byTeam = (await api('get', url + '?teamId=' + team).expect(200)).body.data;
    expect(byTeam.total).toBe(1);
    expect(byTeam.items[0].id).toBe(candidates[154]);
    await api('get', url + '?departmentId=invalid').expect(400);
    const empty = (await api('get', url + '?departmentId=' + randomUUID()).expect(200)).body.data;
    expect(empty).toMatchObject({ items: [], total: 0 });
  });
  it('SQL recipients obey restrictive multi-role parent scopes and cannot be assigned by tampering', async () => {
    const restricted = (
      await c.dataSource
        .getRepository(RoleEntity)
        .save({ code: 'FINAL_SELF', name: '限制客户', status: 'ACTIVE', isSystem: false })
    ).id;
    await c.dataSource.getRepository(RoleDataScopeEntity).insert({
      roleId: restricted,
      resourceCode: 'customer',
      action: 'read',
      scopeType: 'SELF',
      includeDescendants: false,
    });
    await c.dataSource
      .getRepository(UserRoleEntity)
      .insert({ roleId: restricted, userId: candidates[154] });
    const result = (
      await api('get', 'service/tickets/' + ticket + '/assignees?q=分页候选154').expect(200)
    ).body.data;
    expect(result).toMatchObject({ items: [], total: 0 });
    await api('post', 'service/tickets/' + ticket + '/assign', {
      ownerId: candidates[154],
      expectedVersion: 1,
      reason: '验证越权分派',
    }).expect(404);
    await c.dataSource
      .getRepository(UserRoleEntity)
      .delete({ roleId: restricted, userId: candidates[154] });
  });
  it('delivery candidates are paged in SQL including department/team variants', async () => {
    const result = (
      await api(
        'get',
        'delivery/projects/' + project + '/assignees?q=分页候选154&pageSize=1&page=2',
      ).expect(200)
    ).body.data;
    expect(result.total).toBe(2);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].ownerId).toBe(candidates[154]);
    const teamOnly = (
      await api('get', 'delivery/projects/' + project + '/assignees?teamId=' + team).expect(200)
    ).body.data;
    expect(teamOnly.total).toBe(1);
    expect(teamOnly.items[0].teamId).toBe(team);
  });
  it('cleans tombstones and old interrupted uploads; preserves active and recent files; repeated jobs are idempotent', async () => {
    const service = c.app.get(TicketAttachmentsService),
      directory = process.env.TICKET_STORAGE_DIR!;
    await mkdir(directory, { recursive: true });
    const active = randomUUID(),
      deleted = randomUUID(),
      orphan = randomUUID(),
      recent = randomUUID();
    for (const id of [active, deleted, orphan, recent])
      await writeFile(resolve(directory, id + '.bin'), '测试附件');
    const old = new Date(Date.now() - 2 * 86400000);
    await utimes(resolve(directory, orphan + '.bin'), old, old);
    for (const id of [active, deleted])
      await c.dataSource.getRepository(Attachment).save({
        id,
        ticketId: ticket,
        uploadedBy: owner,
        originalName: '验证.txt',
        byteSize: 12,
        sha256: '0'.repeat(64),
        deletedAt: id === deleted ? new Date() : null,
      });
    await service.cleanup();
    await service.cleanup();
    await expect(stat(resolve(directory, active + '.bin'))).resolves.toBeTruthy();
    await expect(stat(resolve(directory, recent + '.bin'))).resolves.toBeTruthy();
    await expect(stat(resolve(directory, deleted + '.bin'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    await expect(stat(resolve(directory, orphan + '.bin'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    expect(
      await c.dataSource
        .getRepository(OperationLogEntity)
        .countBy({ action: 'ticket.attachment_purged', resourceId: deleted }),
    ).toBe(1);
    expect(await c.dataSource.getRepository(Attachment).countBy({ id: active })).toBe(1);
  });
  it('failed unlink remains retryable and a real Bull cleanup job completes after recovery', async () => {
    const directory = process.env.TICKET_STORAGE_DIR!,
      id = randomUUID(),
      target = resolve(directory, id + '.bin');
    await mkdir(target);
    await writeFile(resolve(target, 'blocker'), 'synthetic');
    await c.dataSource.getRepository(Attachment).save({
      id,
      ticketId: ticket,
      uploadedBy: owner,
      originalName: '重试.txt',
      byteSize: 9,
      sha256: '0'.repeat(64),
      deletedAt: new Date(),
    });
    await expect(c.app.get(TicketAttachmentsService).cleanup()).rejects.toThrow();
    expect(
      await c.dataSource
        .getRepository(OperationLogEntity)
        .countBy({ resourceId: id, action: 'ticket.attachment_cleanup_failed' }),
    ).toBe(1);
    await rm(resolve(target, 'blocker'));
    await rmdir(target);
    const queue = c.app.get<Queue>(getQueueToken('ticket-attachments'));
    const job = await queue.add('cleanup', {}, { removeOnComplete: false, attempts: 2 });
    await job.finished();
    expect(
      await c.dataSource
        .getRepository(OperationLogEntity)
        .countBy({ resourceId: id, action: 'ticket.attachment_purged' }),
    ).toBe(1);
  });
  it('reads lifecycle audit events beyond 200 with real actor names and search', async () => {
    await c.dataSource.getRepository(OperationLogEntity).insert(
      Array.from({ length: 221 }, (_, i) => ({
        id: randomUUID(),
        userId: owner,
        action: 'customer.test',
        resourceType: 'customer',
        resourceId: customer,
        result: 'SUCCESS' as const,
        summary: '历史核对' + String(i).padStart(3, '0'),
      })),
    );
    const result = (
      await api(
        'get',
        'business-overview/customers/' + customer + '/lifecycle?q=历史核对&page=12&pageSize=20',
      ).expect(200)
    ).body.data;
    expect(result.eventTotal).toBe(221);
    expect(result.events).toHaveLength(1);
    expect(result.events[0].actorName).toBe('规模管理员');
    const byActor = (
      await api(
        'get',
        'business-overview/customers/' + customer + '/lifecycle?q=规模管理员&pageSize=1',
      ).expect(200)
    ).body.data;
    expect(byActor.eventTotal).toBeGreaterThanOrEqual(221);
  });
  it('sorts lifecycle events by real time before paginating in both directions', async () => {
    await c.dataSource.getRepository(OperationLogEntity).insert([
      {
        id: randomUUID(),
        userId: owner,
        action: 'customer.lifecycle_sort_test',
        resourceType: 'customer',
        resourceId: customer,
        result: 'SUCCESS' as const,
        summary: '生命周期排序测试最早',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
      {
        id: randomUUID(),
        userId: owner,
        action: 'customer.lifecycle_sort_test',
        resourceType: 'customer',
        resourceId: customer,
        result: 'SUCCESS' as const,
        summary: '生命周期排序测试中间',
        createdAt: new Date('2026-01-02T00:00:00.000Z'),
      },
      {
        id: randomUUID(),
        userId: owner,
        action: 'customer.lifecycle_sort_test',
        resourceType: 'customer',
        resourceId: customer,
        result: 'SUCCESS' as const,
        summary: '生命周期排序测试最新',
        createdAt: new Date('2026-01-03T00:00:00.000Z'),
      },
    ]);
    const latest = (
      await api(
        'get',
        `business-overview/customers/${customer}/lifecycle?q=生命周期排序测试&page=1&pageSize=1&sort=latest`,
      ).expect(200)
    ).body.data;
    expect(latest.eventTotal).toBe(3);
    expect(latest.eventSort).toBe('latest');
    expect(latest.events[0].summary).toBe('生命周期排序测试最新');
    const latestPageTwo = (
      await api(
        'get',
        `business-overview/customers/${customer}/lifecycle?q=生命周期排序测试&page=2&pageSize=1&sort=latest`,
      ).expect(200)
    ).body.data;
    expect(latestPageTwo.events[0].summary).toBe('生命周期排序测试中间');
    const earliest = (
      await api(
        'get',
        `business-overview/customers/${customer}/lifecycle?q=生命周期排序测试&page=1&pageSize=1&sort=earliest`,
      ).expect(200)
    ).body.data;
    expect(earliest.eventSort).toBe('earliest');
    expect(earliest.events[0].summary).toBe('生命周期排序测试最早');
  });
  it('expired signed origins can renew and concurrent plans cannot share an outcome contract', async () => {
    await c.dataSource.getRepository(ContractEntity).update(contract, { expiryDate: '2026-02-01' });
    const createPlan = () =>
      post('customer-success/plans', {
        name: '到期续约计划',
        customerId: customer,
        contractId: contract,
        kind: 'RENEWAL',
        health: 'WATCH',
        assessment: '已到期合同人工回访依据',
        targetDate: '2099-01-01',
        nextFollowUpAt: '2099-01-01T00:00:00Z',
        expectedAmount: '100.00',
        currency: 'CNY',
      });
    const first = await createPlan(),
      second = await createPlan();
    for (const p of [first, second]) {
      const active = await post('customer-success/plans/' + p.id + '/state', {
        status: 'IN_PROGRESS',
        expectedVersion: 1,
        reason: '确认执行到期续约',
        confirmed: true,
      });
      expect(active.status).toBe('IN_PROGRESS');
    }
    const outcome = await post('contracts', {
      name: '续约结果合同',
      customerId: customer,
      amount: '100.00',
      signDate: '2026-01-01',
      archiveReference: 'FINAL-RENEWAL',
    });
    await post('contracts/' + outcome.id + '/status', { status: 'SIGNED', signedConfirmed: true });
    const results = await Promise.all(
      [first, second].map((p) =>
        api('post', 'customer-success/plans/' + p.id + '/state', {
          status: 'WON',
          expectedVersion: 2,
          reason: '关联真实新签合同',
          confirmed: true,
          outcomeContractId: outcome.id,
        }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const snapshot = await c.app.get(BusinessInsightsService).snapshot('customer', customer, owner);
    expect(snapshot.accessRefs.find((r) => r.kind === 'delivery')?.ids).toContain(project);
    expect(snapshot.accessRefs.find((r) => r.kind === 'ticket')?.ids).toContain(ticket);
    expect(snapshot.metrics.some((m) => m.value.includes('manualHealth'))).toBe(true);
  });
  it('M6 document bindings enforce current reader/editor and terminal-state permissions', async () => {
    for (const [businessType, businessId] of [
      ['ticket', ticket],
      ['delivery', project],
    ] as const) {
      const binding = await post('documents/bindings', {
        businessType,
        businessId,
        docId: 'ISOLATED-' + randomUUID(),
        name: '业务协同报告',
        category: 'OTHER',
      });
      const authorized = await c.app
        .get(DocumentBindingsService)
        .authorizeSnapshot(binding.id, owner);
      expect(authorized.businessId).toBe(businessId);
      const session = await c.dataSource.getRepository(JitwordSessionEntity).save({
        bindingId: binding.id,
        businessType,
        businessId,
        actorId: owner,
        docId: binding.docId,
        jti: null,
        origin: 'http://127.0.0.1:5173',
        permission: 'READ',
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + 60000),
        revokeAttempts: 0,
      });
      const otherSession = await c.dataSource
        .getRepository(JitwordSessionEntity)
        .save({ ...session, id: randomUUID(), actorId: candidates[0] });
      await c.app
        .get(JitwordSessionService)
        .revokeForUserBusiness(owner, 'customer', customer, 'TEST_SHARE_REVOKED');
      expect(
        (await c.dataSource.getRepository(JitwordSessionEntity).findOneByOrFail({ id: session.id }))
          .status,
      ).toBe('REVOKE_PENDING');
      expect(
        (
          await c.dataSource
            .getRepository(JitwordSessionEntity)
            .findOneByOrFail({ id: otherSession.id })
        ).status,
      ).toBe('ACTIVE');
      await c.app
        .get(JitwordSessionService)
        .revokeForBusiness('customer', customer, 'TEST_PARENT_SCOPE_CHANGED');
      expect(
        (await c.dataSource.getRepository(JitwordSessionEntity).findOneByOrFail({ id: session.id }))
          .status,
      ).toBe('REVOKE_PENDING');
      if (businessType === 'ticket') {
        const { ServiceTicketEntity } = await import('../src/operations/ticket.entity');
        await c.dataSource.getRepository(ServiceTicketEntity).update(ticket, { status: 'CLOSED' });
        await expect(
          c.app.get(DocumentBindingsService).authorizeSnapshot(binding.id, owner, true),
        ).rejects.toThrow('状态');
        await expect(
          c.app.get(DocumentBindingsService).authorizeSnapshot(binding.id, owner),
        ).resolves.toBeTruthy();
      }
    }
  });
});
