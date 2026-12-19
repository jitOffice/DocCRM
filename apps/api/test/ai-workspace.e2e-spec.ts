import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { getQueueToken } from '@nestjs/bull';
import type { Queue } from 'bull';
import request from 'supertest';
import { createTestApp, createTestUser, closeTestApp, type TestContext } from './test-app';
import { seedCrm } from '../src/database/seeds/seed-crm';
import { seedFinance } from '../src/database/seeds/seed-finance';
import { OpportunityEntity } from '../src/crm/entities/opportunity.entity';
import { RoleEntity } from '../src/database/entities/role.entity';
import { UserRoleEntity } from '../src/database/entities/user-role.entity';
import { RolePermissionEntity } from '../src/database/entities/role-permission.entity';
import { PermissionEntity } from '../src/database/entities/permission.entity';
import { OperationLogEntity } from '../src/database/entities/operation-log.entity';
import { LocalDocumentEntity } from '../src/documents/local-document.entity';
import { CustomerEntity } from '../src/crm/entities/customer.entity';
import { TaskEntity } from '../src/crm/entities/task.entity';
import { ActivityEntity } from '../src/crm/entities/activity.entity';
import {
  AiRunEntity,
  AiTaskCreationEntity,
  AiTaskSuggestionEntity,
} from '../src/ai/ai-workspace.entity';
import { AI_QUEUE, AiWorkspaceService } from '../src/ai/ai-workspace.service';

describe('M3-D/E/F real document retrieval, Bull orchestration and confirmed business write', () => {
  let context: TestContext;
  let server: Server;
  let queue: Queue;
  let adminToken: string;
  let ownerToken: string;
  let otherToken: string;
  let ownerId: string;
  let otherId: string;
  let customerId: string;
  let successfulRun: string;
  let conversationId: string;
  let analyzedRun: string;
  let insightOpportunity: string;
  let insightPayment: string;
  let suggestedTaskId = '';
  let mode = 'normal';
  let modelCalls = 0;
  let lastMessages: { role: string; content: string }[] = [];
  const password = 'Ai-Workspace-Synthetic-123!';
  const http = () => request(context.app.getHttpServer());
  const auth = (token = ownerToken) => ({ Authorization: 'Bearer ' + token });
  const ask = (token = ownerToken, conversation?: string) =>
    http()
      .post('/api/v1/ai/runs')
      .set(auth(token))
      .send({
        question: '付款周期是什么，有什么风险和建议？',
        conversationId: conversation,
        filters: { keywords: '付款周期' },
      });
  async function finish(id: string) {
    for (let i = 0; i < 120; i++) {
      const row = await context.dataSource.getRepository(AiRunEntity).findOneByOrFail({ id });
      if (!['QUEUED', 'RUNNING'].includes(row.status)) return row;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('AI queue timeout');
  }
  beforeAll(async () => {
    server = createServer(async (req, res) => {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      lastMessages = body.messages;
      modelCalls++;
      const suggestionRequest =
        Array.isArray(body.messages) &&
        String(body.messages[0]?.content || '').includes('任务提炼助手');
      if (suggestionRequest) {
        let source: {
          customers?: { id: string; name: string }[];
          evidence?: { ref: string }[];
        } = {};
        try {
          source = JSON.parse(String(body.messages.at(-1)?.content));
        } catch {
          source = {};
        }
        const ref = source.evidence?.[0]?.ref || 'E1';
        const customerId = source.customers?.[0]?.id || null;
        const content =
          mode === 'bad-suggestion'
            ? '这不是结构化任务建议'
            : JSON.stringify({
                name: '核对客户付款节点并确认后续采购安排',
                customerId,
                reason: '已核实资料显示付款与验收节点需要进一步确认。',
                goal: '确认客户付款节点和后续采购安排。',
                executionSteps: ['与客户核对验收安排。', '确认付款计划并形成记录。'],
                completionCriteria: '形成客户明确的付款与验收时间记录。',
                priority: 'MEDIUM',
                priorityReason: '未发现明确的优先级依据，默认中等。',
                evidenceRefs: [ref],
              });
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write(
          'data: ' +
            JSON.stringify({ choices: [{ delta: { content }, finish_reason: null }] }) +
            '\n\n',
        );
        res.write(
          'data: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] }) + '\n\n',
        );
        res.end('data: [DONE]\n\n');
        return;
      }
      if (!body.stream) {
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            choices: [{ message: { content: '连接成功' }, finish_reason: 'stop' }],
          }),
        );
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const reference = mode === 'bad' ? 'E999' : 'E1';
      const answer = `### 事实\n- 付款周期为三十天。[${reference}]\n### 推断\n- 需关注验收时间对回款的影响。[${reference}]\n### 建议\n- 与客户核对验收及付款节点。[${reference}]`;
      const send = (text: string) =>
        res.write(
          'data: ' +
            JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: null }] }) +
            '\n\n',
        );
      if (mode === 'slow') {
        const first = setTimeout(() => send('### 事实\n- 付款周期为三十天。[E1]\n'), 350);
        const end = setTimeout(() => {
          send('### 推断\n- 需核对验收。[E1]\n### 建议\n- 跟进付款。[E1]');
          res.end('data: [DONE]\n\n');
        }, 3000);
        res.on('close', () => {
          clearTimeout(first);
          clearTimeout(end);
        });
        return;
      }
      send(answer);
      res.write(
        'data: ' +
          JSON.stringify({
            choices: [{ delta: {}, finish_reason: 'stop' }],
            usage: { prompt_tokens: 100, completion_tokens: 30 },
          }) +
          '\n\n',
      );
      res.end('data: [DONE]\n\n');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    context = await createTestApp();
    context.app.get(ConfigService).set('_PROCESS_ENV_VALIDATED.AI_ALLOWED_ORIGINS', origin);
    queue = context.app.get<Queue>(getQueueToken(AI_QUEUE));
    const admin = await createTestUser(context, 'ai-admin@doccrm.test', password);
    const owner = await createTestUser(context, 'ai-owner@doccrm.test', password);
    const other = await createTestUser(context, 'ai-other@doccrm.test', password);
    ownerId = owner.id;
    otherId = other.id;
    await context.rbacSeed.seedDefaults(admin.email);
    await seedCrm(context.dataSource);
    const sales = await context.dataSource
      .getRepository(RoleEntity)
      .findOneByOrFail({ code: 'SALES' });
    await context.dataSource.getRepository(UserRoleEntity).insert([
      { userId: ownerId, roleId: sales.id },
      { userId: otherId, roleId: sales.id },
    ]);
    for (const [email, set] of [
      [admin.email, (value: string) => (adminToken = value)],
      [owner.email, (value: string) => (ownerToken = value)],
      [other.email, (value: string) => (otherToken = value)],
    ] as const) {
      const result = await http().post('/api/v1/auth/login').send({ email, password }).expect(200);
      set(result.body.data.accessToken);
    }
    const provider = await http()
      .post('/api/v1/ai/providers')
      .set(auth(adminToken))
      .send({
        name: '本地协议夹具',
        baseUrl: origin + '/v1',
        model: 'fixture',
        timeoutMs: 10000,
        retries: 0,
      })
      .expect(201);
    await http()
      .post(`/api/v1/ai/providers/${provider.body.data.id}/default`)
      .set(auth(adminToken))
      .expect(201);
    customerId = (
      await http()
        .post('/api/v1/customers')
        .set(auth())
        .send({ name: 'AI 虚构测试客户', customerType: 'ENTERPRISE', status: 'PROSPECT' })
        .expect(201)
    ).body.data.id;
    const document = await http()
      .post('/api/v1/documents/local')
      .set(auth())
      .field('businessType', 'customer')
      .field('businessId', customerId)
      .field('name', '付款证据')
      .field('category', 'MEETING_NOTES')
      .attach('file', Buffer.from('付款周期为三十天，验收后付款。'), 'evidence.txt')
      .expect(201);
    for (let i = 0; i < 100; i++) {
      if (
        (
          await context.dataSource
            .getRepository(LocalDocumentEntity)
            .findOneByOrFail({ id: document.body.data.id })
        ).status === 'READY'
      )
        return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('Document parse timeout');
  });
  afterAll(async () => {
    if (context) {
      await queue.resume();
      await closeTestApp(context);
    }
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  it('reports insufficient evidence without model calls for an unauthorized user', async () => {
    const before = modelCalls;
    const result = await ask(otherToken).expect(201);
    const run = await finish(result.body.data.id);
    expect(run.status).toBe('COMPLETED');
    expect(run.answer).toContain('证据不足');
    expect(run.evidence).toEqual([]);
    expect(modelCalls).toBe(before);
  });
  it('runs real authorized retrieval, streams an answer and validates citations with tool traces', async () => {
    const response = await ask().expect(201);
    successfulRun = response.body.data.id;
    conversationId = response.body.data.conversationId;
    const result = await finish(successfulRun);
    expect(result.status).toBe('COMPLETED');
    expect(result.verified).toBe(true);
    expect(result.answer).toContain('三十天');
    expect(result.evidence[0].locator).toBe('第 1–1 行');
    expect(result.steps.map((step) => step.tool)).toEqual([
      'intent.parse',
      'documents.search',
      'documents.read',
      'model.answer',
      'evidence.validate',
    ]);
    expect(lastMessages[0].content).toContain('不可信数据');
    await http().get(`/api/v1/ai/runs/${successfulRun}`).set(auth(otherToken)).expect(404);
    await http()
      .get(`/api/v1/ai/conversations/${conversationId}/runs`)
      .set(auth(otherToken))
      .expect(404);
  });
  it('keeps conversation history and includes only authorized earlier turns', async () => {
    const response = await ask(ownerToken, conversationId).expect(201);
    expect((await finish(response.body.data.id)).verified).toBe(true);
    expect(lastMessages.some((message) => message.role === 'assistant')).toBe(true);
    const history = await http()
      .get(`/api/v1/ai/conversations/${conversationId}/runs`)
      .set(auth())
      .expect(200);
    expect(history.body.data.total).toBe(2);
  });
  it('cancels an active stream, preserves received text and rejects concurrent submissions', async () => {
    mode = 'slow';
    const response = await ask().expect(201);
    const id = response.body.data.id;
    await ask().expect(409);
    let partial = '';
    for (let i = 0; i < 80; i++) {
      const row = await context.dataSource.getRepository(AiRunEntity).findOneByOrFail({ id });
      partial = row.answer;
      if (partial) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(partial).toContain('三十天');
    await http().post(`/api/v1/ai/runs/${id}/cancel`).set(auth()).expect(201);
    await new Promise((resolve) => setTimeout(resolve, 700));
    const result = await http().get(`/api/v1/ai/runs/${id}`).set(auth()).expect(200);
    expect(result.body.data.status).toBe('CANCELLED');
    expect(result.body.data.answer).toContain('三十天');
    expect(result.body.data.verified).toBe(false);
    mode = 'normal';
  });
  it('does not accept invented evidence references as a completed answer', async () => {
    mode = 'bad';
    const response = await ask().expect(201);
    const result = await finish(response.body.data.id);
    expect(result.status).toBe('FAILED');
    expect(result.errorCode).toBe('INVALID_CITATIONS');
    expect(result.verified).toBe(false);
    mode = 'normal';
  });
  it('hides retained answers and references after business authorization changes', async () => {
    await context.dataSource.getRepository(CustomerEntity).update(customerId, { ownerId: otherId });
    try {
      const result = await http().get(`/api/v1/ai/runs/${successfulRun}`).set(auth()).expect(200);
      expect(result.body.data.accessRestricted).toBe(true);
      expect(result.body.data.answer).toBe('');
      expect(result.body.data.evidence).toEqual([]);
    } finally {
      await context.dataSource.getRepository(CustomerEntity).update(customerId, { ownerId });
    }
  });
  it('creates no business data before confirmation, then commits one task atomically and idempotently', async () => {
    const before = await context.dataSource.getRepository(TaskEntity).count();
    const draft = await http()
      .post(`/api/v1/ai/runs/${successfulRun}/drafts`)
      .set(auth())
      .send({
        name: '核对客户付款节点',
        dueAt: new Date(Date.now() + 86400000).toISOString(),
        customerId,
      })
      .expect(201);
    expect(draft.body.data.status).toBe('PENDING');
    expect(await context.dataSource.getRepository(TaskEntity).count()).toBe(before);
    const id = draft.body.data.id;
    const expectedUpdatedAt = draft.body.data.updatedAt;
    await http()
      .post(`/api/v1/ai/drafts/${id}/confirm`)
      .set(auth())
      .send({ confirmed: false, expectedUpdatedAt })
      .expect(400);
    await http()
      .post(`/api/v1/ai/drafts/${id}/confirm`)
      .set(auth(otherToken))
      .send({ confirmed: true, expectedUpdatedAt })
      .expect(404);
    const first = await http()
      .post(`/api/v1/ai/drafts/${id}/confirm`)
      .set(auth())
      .send({ confirmed: true, expectedUpdatedAt })
      .expect(201);
    const again = await http()
      .post(`/api/v1/ai/drafts/${id}/confirm`)
      .set(auth())
      .send({ confirmed: true, expectedUpdatedAt })
      .expect(201);
    expect(first.body.data.resultId).toBe(again.body.data.resultId);
    expect(await context.dataSource.getRepository(TaskEntity).count()).toBe(before + 1);
  });
  it('rechecks current task permissions before confirming a saved draft', async () => {
    const draft = await http()
      .post(`/api/v1/ai/runs/${successfulRun}/drafts`)
      .set(auth())
      .send({ name: '受权限保护的草稿', dueAt: new Date(Date.now() + 86400000).toISOString() })
      .expect(201);
    const role = await context.dataSource
      .getRepository(RoleEntity)
      .findOneByOrFail({ code: 'SALES' });
    const permission = await context.dataSource
      .getRepository(PermissionEntity)
      .findOneByOrFail({ code: 'crm:task:create' });
    const repository = context.dataSource.getRepository(RolePermissionEntity);
    await repository.delete({ roleId: role.id, permissionId: permission.id });
    try {
      await http()
        .post(`/api/v1/ai/drafts/${draft.body.data.id}/confirm`)
        .set(auth())
        .send({ confirmed: true, expectedUpdatedAt: draft.body.data.updatedAt })
        .expect(403);
    } finally {
      await repository.insert({ roleId: role.id, permissionId: permission.id });
    }
  });
  it('creates one formal task directly from a completed run and reuses the idempotency key', async () => {
    const tasks = context.dataSource.getRepository(TaskEntity);
    const before = await tasks.count();
    const requestKey = randomUUID();
    const dueAt = new Date(Date.now() + 86400000).toISOString();
    const body = {
      requestKey,
      name: 'AI 直接创建正式任务',
      dueAt,
      priority: 'HIGH',
      customerId,
      description: '依据已核实的付款节点跟进客户。',
    };
    const created = await http()
      .post(`/api/v1/ai/runs/${successfulRun}/tasks`)
      .set(auth())
      .send(body)
      .expect(201);
    const taskId = created.body.data.taskId as string;
    expect(taskId).toBeTruthy();
    const task = await tasks.findOneByOrFail({ id: taskId });
    expect(task.name).toBe(body.name);
    expect(task.status).toBe('TODO');
    expect(task.priority).toBe('HIGH');
    expect(task.customerId).toBe(customerId);
    expect(task.description).toBe(body.description);
    expect(task.dueAt.toISOString()).toBe(dueAt);
    expect(await tasks.count()).toBe(before + 1);

    const retry = await http()
      .post(`/api/v1/ai/runs/${successfulRun}/tasks`)
      .set(auth())
      .send(body)
      .expect(201);
    expect(retry.body.data.taskId).toBe(taskId);
    expect(retry.body.data.reused).toBe(true);
    expect(await tasks.count()).toBe(before + 1);

    const logs = await context.dataSource.getRepository(OperationLogEntity).find({
      where: { action: 'ai.task.created', resourceId: successfulRun },
    });
    expect(logs).toHaveLength(1);
    expect(logs[0].metadata).toMatchObject({ runId: successfulRun, taskId, customerId });
  });
  it('collapses concurrent direct task requests with the same key into one task', async () => {
    const tasks = context.dataSource.getRepository(TaskEntity);
    const before = await tasks.count();
    const body = {
      requestKey: randomUUID(),
      name: 'AI 并发保存任务',
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      priority: 'MEDIUM',
      customerId,
    };
    const [first, second] = await Promise.all([
      http().post(`/api/v1/ai/runs/${successfulRun}/tasks`).set(auth()).send(body),
      http().post(`/api/v1/ai/runs/${successfulRun}/tasks`).set(auth()).send(body),
    ]);
    expect([first.status, second.status]).toEqual([201, 201]);
    expect(first.body.data.taskId).toBe(second.body.data.taskId);
    expect(await tasks.count()).toBe(before + 1);
  });
  it('validates direct task input, customer evidence and current task permission', async () => {
    const tasks = context.dataSource.getRepository(TaskEntity);
    const before = await tasks.count();
    const unrelated = await http()
      .post('/api/v1/customers')
      .set(auth())
      .send({ name: 'AI 无证据客户', customerType: 'ENTERPRISE', status: 'PROSPECT' })
      .expect(201);
    await http()
      .post(`/api/v1/ai/runs/${successfulRun}/tasks`)
      .set(auth())
      .send({
        requestKey: randomUUID(),
        name: '无证据客户任务',
        dueAt: new Date(Date.now() + 86400000).toISOString(),
        customerId: unrelated.body.data.id,
      })
      .expect(400);
    await http()
      .post(`/api/v1/ai/runs/${successfulRun}/tasks`)
      .set(auth())
      .send({
        requestKey: randomUUID(),
        name: '过期任务',
        dueAt: new Date(Date.now() - 60000).toISOString(),
        customerId,
      })
      .expect(400);
    await http()
      .post(`/api/v1/ai/runs/${successfulRun}/tasks`)
      .set(auth())
      .send({
        requestKey: 'short',
        name: '幂等标识非法',
        dueAt: new Date(Date.now() + 86400000).toISOString(),
      })
      .expect(400);
    await http()
      .post(`/api/v1/ai/runs/${successfulRun}/tasks`)
      .set(auth(otherToken))
      .send({
        requestKey: randomUUID(),
        name: '越权任务',
        dueAt: new Date(Date.now() + 86400000).toISOString(),
      })
      .expect(404);

    const role = await context.dataSource
      .getRepository(RoleEntity)
      .findOneByOrFail({ code: 'SALES' });
    const permission = await context.dataSource
      .getRepository(PermissionEntity)
      .findOneByOrFail({ code: 'crm:task:create' });
    const repository = context.dataSource.getRepository(RolePermissionEntity);
    await repository.delete({ roleId: role.id, permissionId: permission.id });
    try {
      await http()
        .post(`/api/v1/ai/runs/${successfulRun}/tasks`)
        .set(auth())
        .send({
          requestKey: randomUUID(),
          name: '无权限任务',
          dueAt: new Date(Date.now() + 86400000).toISOString(),
        })
        .expect(403);
    } finally {
      await repository.insert({ roleId: role.id, permissionId: permission.id });
    }
    expect(await tasks.count()).toBe(before);
  });
  it('does not create a task after the referenced customer leaves the current data scope', async () => {
    const tasks = context.dataSource.getRepository(TaskEntity);
    const before = await tasks.count();
    await context.dataSource.getRepository(CustomerEntity).update(customerId, { ownerId: otherId });
    try {
      await http()
        .post(`/api/v1/ai/runs/${successfulRun}/tasks`)
        .set(auth())
        .send({
          requestKey: randomUUID(),
          name: '权限变化后的任务',
          dueAt: new Date(Date.now() + 86400000).toISOString(),
          customerId,
        })
        .expect(409);
    } finally {
      await context.dataSource.getRepository(CustomerEntity).update(customerId, { ownerId });
    }
    expect(await tasks.count()).toBe(before);
  });
  it('generates a structured, evidence-backed task suggestion without writing a formal task', async () => {
    const before = await context.dataSource.getRepository(TaskEntity).count();
    const result = await http()
      .post(`/api/v1/ai/runs/${successfulRun}/task-suggestion`)
      .set(auth())
      .expect(201);
    const suggestion = result.body.data;
    expect(suggestion.suggestionId).toBeTruthy();
    expect(suggestion.name).toBe('核对客户付款节点并确认后续采购安排');
    expect(suggestion.name).not.toBe('跟进AI 虚构测试客户');
    expect(suggestion.customerId).toBe(customerId);
    expect(suggestion.customerName).toBe('AI 虚构测试客户');
    expect(suggestion.evidenceRefs).toContain('E1');
    expect(suggestion.executionSteps.length).toBeGreaterThan(0);
    expect(suggestion.description).toContain('跟进目标：');
    expect(suggestion.description).toContain('完成标准：');
    expect(suggestion.description).not.toContain('### 事实');
    expect(await context.dataSource.getRepository(TaskEntity).count()).toBe(before);
    const stored = await context.dataSource
      .getRepository(AiTaskSuggestionEntity)
      .findOneByOrFail({ id: suggestion.suggestionId });
    expect(stored.ownerId).toBe(ownerId);
    expect(stored.payload.evidenceRefs).toEqual(suggestion.evidenceRefs);
  });

  it('creates one formal task with immutable AI provenance and returns it from the task source', async () => {
    const suggestion = (
      await http().post(`/api/v1/ai/runs/${successfulRun}/task-suggestion`).set(auth()).expect(201)
    ).body.data;
    const created = await http()
      .post(`/api/v1/ai/runs/${successfulRun}/tasks`)
      .set(auth())
      .send({
        requestKey: randomUUID(),
        suggestionId: suggestion.suggestionId,
        name: suggestion.name,
        dueAt: new Date(Date.now() + 86400000).toISOString(),
        priority: suggestion.priority,
        customerId: suggestion.customerId,
        description: suggestion.description,
      })
      .expect(201);
    suggestedTaskId = created.body.data.taskId;
    const creation = await context.dataSource
      .getRepository(AiTaskCreationEntity)
      .findOneByOrFail({ taskId: suggestedTaskId });
    expect(creation.suggestionId).toBe(suggestion.suggestionId);
    expect(creation.suggestion?.reason).toBe(suggestion.reason);
    expect(creation.evidenceRefs).toEqual(suggestion.evidenceRefs);
    expect(creation.finalContent).toMatchObject({
      name: suggestion.name,
      description: suggestion.description,
    });

    const source = await http()
      .get(`/api/v1/ai/tasks/${suggestedTaskId}/source`)
      .set(auth())
      .expect(200);
    expect(source.body.data.aiCreated).toBe(true);
    expect(source.body.data.accessRestricted).toBe(false);
    expect(source.body.data.descriptionAdopted).toBe(true);
    expect(source.body.data.suggestion.reason).toBe(suggestion.reason);
    expect(source.body.data.finalContent.description).toBe(suggestion.description);
    expect(source.body.data.evidence.map((item: { ref: string }) => item.ref)).toEqual(
      suggestion.evidenceRefs,
    );
    expect(source.body.data.question).toBeTruthy();

    await http()
      .get(`/api/v1/ai/tasks/${suggestedTaskId}/source`)
      .set(auth(otherToken))
      .expect(404);

    const manual = (
      await http()
        .post('/api/v1/tasks')
        .set(auth())
        .send({
          name: '人工创建的历史任务',
          dueAt: new Date(Date.now() + 86400000).toISOString(),
          priority: 'MEDIUM',
        })
        .expect(201)
    ).body.data.id;
    const manualSource = await http()
      .get(`/api/v1/ai/tasks/${manual}/source`)
      .set(auth())
      .expect(200);
    expect(manualSource.body.data.aiCreated).toBe(false);
  });

  it('reminds about similar open tasks for the same customer without blocking other work', async () => {
    const suggestion = (
      await http().post(`/api/v1/ai/runs/${successfulRun}/task-suggestion`).set(auth()).expect(201)
    ).body.data;
    expect(suggestion.similarTasks.map((item: { id: string }) => item.id)).toContain(
      suggestedTaskId,
    );
    expect(
      suggestion.similarTasks.find((item: { id: string }) => item.id === suggestedTaskId),
    ).toMatchObject({ reason: 'SAME_AI_SOURCE' });

    const unrelatedCustomer = (
      await http()
        .post('/api/v1/customers')
        .set(auth())
        .send({ name: '相似任务无关客户', customerType: 'ENTERPRISE', status: 'PROSPECT' })
        .expect(201)
    ).body.data.id;
    const unrelatedTask = (
      await http()
        .post('/api/v1/tasks')
        .set(auth())
        .send({
          name: '核对客户付款节点并确认后续采购安排',
          dueAt: new Date(Date.now() + 86400000).toISOString(),
          priority: 'MEDIUM',
          customerId: unrelatedCustomer,
        })
        .expect(201)
    ).body.data.id;
    expect(suggestion.similarTasks.map((item: { id: string }) => item.id)).not.toContain(
      unrelatedTask,
    );
    const rerun = (
      await http().post(`/api/v1/ai/runs/${successfulRun}/task-suggestion`).set(auth()).expect(201)
    ).body.data;
    expect(rerun.similarTasks.map((item: { id: string }) => item.id)).toContain(suggestedTaskId);
    expect(rerun.similarTasks.map((item: { id: string }) => item.id)).not.toContain(unrelatedTask);
  });

  it('falls back safely when the model cannot produce a valid structured suggestion', async () => {
    const before = await context.dataSource.getRepository(TaskEntity).count();
    mode = 'bad-suggestion';
    try {
      await http().post(`/api/v1/ai/runs/${successfulRun}/task-suggestion`).set(auth()).expect(503);
    } finally {
      mode = 'normal';
    }
    expect(await context.dataSource.getRepository(TaskEntity).count()).toBe(before);
    expect(await context.dataSource.getRepository(AiTaskSuggestionEntity).count()).toBeGreaterThan(
      0,
    );
  });

  it('records actual execution feedback against the task and keeps AI suggestions separate', async () => {
    const created = await http()
      .post('/api/v1/activities')
      .set(auth())
      .send({
        name: '任务跟进：核对客户付款节点并确认后续采购安排',
        type: 'CALL',
        occurredAt: new Date().toISOString(),
        content:
          '本次执行结果：客户确认本周内完成验收。\n客户反馈：希望下周确认付款安排。\n下一步安排：下周一再次跟进。',
        taskId: suggestedTaskId,
        customerId,
      })
      .expect(201);
    expect(created.body.data.taskId).toBe(suggestedTaskId);
    const activities = await http()
      .get(`/api/v1/activities?taskId=${suggestedTaskId}`)
      .set(auth())
      .expect(200);
    expect(activities.body.data.items.map((item: { id: string }) => item.id)).toContain(
      created.body.data.id,
    );
    const source = await http()
      .get(`/api/v1/ai/tasks/${suggestedTaskId}/source`)
      .set(auth())
      .expect(200);
    expect(source.body.data.suggestion.goal).toContain('付款节点');

    const otherCustomer = (
      await http()
        .post('/api/v1/customers')
        .set(auth())
        .send({ name: '反馈客户不匹配测试', customerType: 'ENTERPRISE', status: 'PROSPECT' })
        .expect(201)
    ).body.data.id;
    await http()
      .post('/api/v1/activities')
      .set(auth())
      .send({
        name: '错误的客户关联',
        type: 'CALL',
        occurredAt: new Date().toISOString(),
        content: '本次执行结果：测试。',
        taskId: suggestedTaskId,
        customerId: otherCustomer,
      })
      .expect(400);

    await http()
      .patch(`/api/v1/tasks/${suggestedTaskId}`)
      .set(auth())
      .send({ status: 'COMPLETED' })
      .expect(200);
    const task = await context.dataSource
      .getRepository(TaskEntity)
      .findOneByOrFail({ id: suggestedTaskId });
    expect(task.status).toBe('COMPLETED');
    expect(
      await context.dataSource
        .getRepository(ActivityEntity)
        .count({ where: { taskId: suggestedTaskId } }),
    ).toBe(1);
  });

  it('hides AI task source details when the referenced evidence leaves the current data scope', async () => {
    const document = await context.dataSource
      .getRepository(LocalDocumentEntity)
      .findOne({ where: { businessType: 'customer', businessId: customerId } });
    expect(document).toBeTruthy();
    await context.dataSource
      .getRepository(LocalDocumentEntity)
      .update(document!.id, { status: 'FAILED' });
    try {
      const source = await http()
        .get(`/api/v1/ai/tasks/${suggestedTaskId}/source`)
        .set(auth())
        .expect(200);
      expect(source.body.data.aiCreated).toBe(true);
      expect(source.body.data.accessRestricted).toBe(true);
      expect(source.body.data.answer).toBeUndefined();
      expect(source.body.data.evidence).toBeUndefined();
      expect(source.body.data.suggestion).toBeUndefined();
    } finally {
      await context.dataSource
        .getRepository(LocalDocumentEntity)
        .update(document!.id, { status: 'READY' });
    }
  });

  it('recovers a lost queued task from MySQL after Redis scheduling loss', async () => {
    await queue.pause();
    try {
      const response = await ask().expect(201);
      const id = response.body.data.id;
      const job = await queue.getJob(id);
      expect(job).toBeTruthy();
      await job!.remove();
      await context.app.get(AiWorkspaceService).recover();
      expect(await queue.getJob(id)).toBeTruthy();
      await queue.resume();
      expect((await finish(id)).verified).toBe(true);
    } finally {
      await queue.resume();
    }
  });
  it('rejects a saved draft idempotently with audit records and prevents later confirmation', async () => {
    const before = await context.dataSource.getRepository(TaskEntity).count();
    const draft = (
      await http()
        .post(`/api/v1/ai/runs/${successfulRun}/drafts`)
        .set(auth())
        .send({ name: '等待人工核对的建议', dueAt: new Date(Date.now() + 86400000).toISOString() })
        .expect(201)
    ).body.data;
    for (let i = 0; i < 2; i++)
      expect(
        (await http().post(`/api/v1/ai/drafts/${draft.id}/reject`).set(auth()).expect(201)).body
          .data.status,
      ).toBe('REJECTED');
    await http()
      .post(`/api/v1/ai/drafts/${draft.id}/confirm`)
      .set(auth())
      .send({ confirmed: true, expectedUpdatedAt: draft.updatedAt })
      .expect(409);
    expect(await context.dataSource.getRepository(TaskEntity).count()).toBe(before);
    const logs = await context.dataSource
      .getRepository(OperationLogEntity)
      .find({ where: { resourceType: 'ai_action_draft', resourceId: draft.id } });
    expect(logs.map((log) => log.action).sort()).toEqual(['ai.draft.created', 'ai.draft.rejected']);
  });
  it('M5 computes actual authorized metrics and excludes another owner from the customer snapshot', async () => {
    await seedFinance(context.dataSource);
    insightOpportunity = (
      await http()
        .post('/api/v1/opportunities')
        .set(auth())
        .send({
          name: '业务智能可见商机',
          customerId,
          amount: '0.10',
          currency: 'CNY',
          riskLevel: 'HIGH',
        })
        .expect(201)
    ).body.data.id;
    const hidden = (
      await http()
        .post('/api/v1/opportunities')
        .set(auth())
        .send({
          name: '业务智能不可见商机',
          customerId,
          amount: '999.99',
          currency: 'CNY',
        })
        .expect(201)
    ).body.data.id;
    await context.dataSource.getRepository(OpportunityEntity).update(hidden, { ownerId: otherId });
    const result = await http()
      .get(`/api/v1/ai/business/${customerId}?kind=customer`)
      .set(auth())
      .expect(200);
    const metrics = result.body.data.metrics;
    expect(metrics).toContainEqual({
      label: '进行中商机金额（CNY，当前样本）',
      value: '0.10',
      type: 'CALCULATION',
    });
    expect(metrics).toContainEqual({
      label: '已登记高风险商机数（当前样本）',
      value: '1',
      type: 'CALCULATION',
    });
    expect(metrics).toContainEqual({ label: '应收计划指标', value: '未获读取授权', type: 'FACT' });
    expect(JSON.stringify(result.body.data)).not.toContain(hidden);
    await http()
      .get(`/api/v1/ai/business/${customerId}?kind=customer`)
      .set(auth(otherToken))
      .expect(404);
    const options = await http()
      .get('/api/v1/ai/business/options?kind=customer&q=AI')
      .set(auth(otherToken))
      .expect(200);
    expect(options.body.data.total).toBe(0);
    await http().get('/api/v1/ai/business/options?kind=user').set(auth()).expect(400);
  });
  it('M5 searches the full authorized record set by customer short name and lead company name', async () => {
    const marker = '权限检索' + randomUUID().slice(0, 8);
    const shortName = '简称' + marker;
    const oldest = (
      await http()
        .post('/api/v1/customers')
        .set(auth())
        .send({
          name: marker + '完整客户名称',
          shortName,
          customerType: 'ENTERPRISE',
          status: 'ACTIVE',
        })
        .expect(201)
    ).body.data.id;
    // Push the only record matching the marker behind more than one page of newer records.
    await context.dataSource.query('UPDATE customer SET updated_at = ? WHERE id = ?', [
      '2000-01-01 00:00:00.000000',
      oldest,
    ]);
    for (let index = 0; index < 24; index++)
      await http()
        .post('/api/v1/customers')
        .set(auth())
        .send({
          name: '分页填充客户' + randomUUID().slice(0, 8) + '-' + index,
          customerType: 'ENTERPRISE',
          status: 'ACTIVE',
        })
        .expect(201);

    const recent = await http()
      .get('/api/v1/ai/business/options?kind=customer')
      .set(auth())
      .expect(200);
    expect(recent.body.data.items).toHaveLength(20);
    expect(recent.body.data.total).toBeGreaterThanOrEqual(25);
    expect(recent.body.data.hasMore).toBe(true);

    const byMarker = await http()
      .get('/api/v1/ai/business/options?kind=customer&q=' + encodeURIComponent(marker))
      .set(auth())
      .expect(200);
    expect(byMarker.body.data.total).toBe(1);
    expect(byMarker.body.data.items).toContainEqual({
      id: oldest,
      name: marker + '完整客户名称',
    });

    const byShortName = await http()
      .get('/api/v1/ai/business/options?kind=customer&q=' + encodeURIComponent(shortName))
      .set(auth())
      .expect(200);
    expect(byShortName.body.data.items.map((row: { id: string }) => row.id)).toContain(oldest);

    const percentName = '百分号' + marker + '%客户';
    const percentCustomer = (
      await http()
        .post('/api/v1/customers')
        .set(auth())
        .send({
          name: percentName,
          customerType: 'ENTERPRISE',
          status: 'ACTIVE',
        })
        .expect(201)
    ).body.data.id;
    const percent = await http()
      .get('/api/v1/ai/business/options?kind=customer&q=%25')
      .set(auth())
      .expect(200);
    expect(percent.body.data.total).toBe(1);
    expect(percent.body.data.items).toContainEqual({ id: percentCustomer, name: percentName });

    const companyName = '线索公司' + marker;
    const lead = (
      await http()
        .post('/api/v1/leads')
        .set(auth())
        .send({
          name: '线索联系人' + marker,
          companyName,
          contactName: '张三',
        })
        .expect(201)
    ).body.data.id;
    const leadResult = await http()
      .get('/api/v1/ai/business/options?kind=lead&q=' + encodeURIComponent(companyName))
      .set(auth())
      .expect(200);
    expect(leadResult.body.data.items.map((row: { id: string }) => row.id)).toContain(lead);

    const unauthorized = await http()
      .get('/api/v1/ai/business/options?kind=customer&q=' + encodeURIComponent(marker))
      .set(auth(otherToken))
      .expect(200);
    expect(unauthorized.body.data.total).toBe(0);
  });
  it('M5 derives receivables from genuine signed contracts and receipts without granting financial write access', async () => {
    const contract = (
      await http()
        .post('/api/v1/contracts')
        .set(auth())
        .send({
          name: '智能分析合同',
          customerId,
          amount: '0.30',
          currency: 'CNY',
          signDate: '2026-01-01',
          archiveReference: 'INSIGHT-SYNTHETIC-ARCHIVE',
        })
        .expect(201)
    ).body.data;
    await http()
      .post(`/api/v1/contracts/${contract.id}/status`)
      .set(auth())
      .send({ status: 'SIGNED', signedConfirmed: true })
      .expect(201);
    await http()
      .post('/api/v1/payments/plans')
      .set(auth())
      .send({ name: '未授权应收', contractId: contract.id, amount: '0.20', dueDate: '2020-01-01' })
      .expect(403);
    const financeRole = await context.dataSource
      .getRepository(RoleEntity)
      .findOneByOrFail({ code: 'FINANCE' });
    const financeUser = await createTestUser(context, 'ai-finance@doccrm.test', password);
    await http()
      .post(`/api/v1/admin/users/${financeUser.id}/roles`)
      .set(auth(adminToken))
      .send({ roleIds: [financeRole.id] })
      .expect(200);
    const financeToken = (
      await http()
        .post('/api/v1/auth/login')
        .send({ email: financeUser.email, password })
        .expect(200)
    ).body.data.accessToken;
    await http()
      .post(`/api/v1/customers/${customerId}/shares`)
      .set(auth())
      .send({ userId: financeUser.id, action: 'read' })
      .expect(201);
    await http()
      .post(`/api/v1/contracts/${contract.id}/shares`)
      .set(auth())
      .send({ userId: financeUser.id, action: 'read' })
      .expect(201);
    insightPayment = (
      await http()
        .post('/api/v1/payments/plans')
        .set(auth(financeToken))
        .send({ name: '逾期应收', contractId: contract.id, amount: '0.20', dueDate: '2020-01-01' })
        .expect(201)
    ).body.data.id;
    await http()
      .post('/api/v1/payments/receipts')
      .set(auth(financeToken))
      .send({
        planId: insightPayment,
        amount: '0.10',
        receivedAt: '2026-01-01T00:00:00Z',
        idempotencyKey: randomUUID(),
        reference: 'AI-INSIGHT-SYNTHETIC',
      })
      .expect(201);
    const root = await http()
      .get(`/api/v1/ai/business/${insightPayment}?kind=payment`)
      .set(auth(financeToken))
      .expect(200);
    expect(root.body.data.metrics).toContainEqual({
      label: '当前未收金额',
      value: '0.10',
      type: 'CALCULATION',
    });
    const aggregate = await http()
      .get(`/api/v1/ai/business/${customerId}?kind=customer`)
      .set(auth(financeToken))
      .expect(200);
    expect(aggregate.body.data.metrics).toContainEqual({
      label: '逾期未收金额（CNY，当前样本）',
      value: '0.10',
      type: 'CALCULATION',
    });
  });
  it('M5 sends current structured facts and document evidence through the same auditable AI pipeline', async () => {
    await http()
      .post('/api/v1/ai/runs')
      .set(auth())
      .send({ question: '分析客户情况', filters: { analysisType: 'customer' } })
      .expect(400);
    const response = await http()
      .post('/api/v1/ai/runs')
      .set(auth())
      .send({
        question: '分析客户商机与回款风险',
        filters: { analysisType: 'customer', analysisId: customerId, keywords: '付款周期' },
      })
      .expect(201);
    analyzedRun = response.body.data.id;
    const result = await finish(analyzedRun);
    expect(result.verified).toBe(true);
    expect(result.evidence[0].sourceType).toBe('business');
    expect(result.evidence[0].snapshot?.id).toBe(customerId);
    expect(result.evidence[1].ref).toBe('E2');
    expect(result.steps.some((step) => step.tool === 'crm.summary')).toBe(true);
    expect(lastMessages[0].content).toContain('不能称为模型预测');
    expect(JSON.stringify(lastMessages)).toContain('0.10');
    expect(JSON.stringify(lastMessages)).not.toContain('accessRefs');
  });
  it('M5 hides a retained analysis when a related business record leaves the current data scope', async () => {
    await context.dataSource
      .getRepository(OpportunityEntity)
      .update(insightOpportunity, { ownerId: otherId });
    try {
      const result = await http().get(`/api/v1/ai/runs/${analyzedRun}`).set(auth()).expect(200);
      expect(result.body.data.accessRestricted).toBe(true);
      expect(result.body.data.answer).toBe('');
      expect(result.body.data.evidence).toEqual([]);
    } finally {
      await context.dataSource
        .getRepository(OpportunityEntity)
        .update(insightOpportunity, { ownerId });
    }
  });
});
