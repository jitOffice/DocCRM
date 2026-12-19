import { ConflictException, NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import type { Queue } from 'bull';
import { AiWorkspaceService } from './ai-workspace.service';
import {
  AiActionDraftEntity,
  AiRunEntity,
} from './ai-workspace.entity';
import { OperationLogEntity } from '../database/entities/operation-log.entity';

describe('AiWorkspaceService.regenerate', () => {
  const createRun = (status: AiRunEntity['status'] = 'COMPLETED') =>
    Object.assign(new AiRunEntity(), {
      id: 'run-1',
      conversationId: 'conversation-1',
      ownerId: 'user-1',
      question: '请总结这个客户的跟进情况',
      filters: { analysisType: 'customer', analysisId: 'customer-1' },
      status,
      providerId: 'provider-1',
      model: 'deepseek-chat',
      answer: '旧回答内容',
      evidence: [],
      steps: [{ tool: 'model.answer', label: '生成回答', status: 'SUCCESS' as const }],
      verified: true,
      cancelRequested: false,
      retrievalMs: 120,
      errorCode: null,
    });

  let run: AiRunEntity;
  let runRepository: {
    findOne: jest.Mock;
    save: jest.Mock;
  };
  let draftRepository: { countBy: jest.Mock };
  let operationRepository: { insert: jest.Mock };
  let manager: { getRepository: jest.Mock };
  let db: {
    createQueryRunner: jest.Mock;
    transaction: jest.Mock;
  };
  let users: { findActiveById: jest.Mock };
  let permissions: { hasPermission: jest.Mock };
  let queue: { getJob: jest.Mock; add: jest.Mock };
  let service: AiWorkspaceService;

  beforeEach(() => {
    run = createRun();
    runRepository = {
      findOne: jest.fn().mockImplementation((options: { order?: unknown }) =>
        Promise.resolve(options.order ? run : run),
      ),
      save: jest.fn(async (value: AiRunEntity) => value),
    };
    draftRepository = { countBy: jest.fn().mockResolvedValue(0) };
    operationRepository = { insert: jest.fn().mockResolvedValue(undefined) };
    manager = {
      getRepository: jest.fn((entity: unknown) => {
        if (entity === AiRunEntity) return runRepository;
        if (entity === AiActionDraftEntity) return draftRepository;
        if (entity === OperationLogEntity) return operationRepository;
        throw new Error('Unexpected repository');
      }),
    };
    db = {
      createQueryRunner: jest.fn(() => ({
        hasTable: jest.fn().mockResolvedValue(true),
        release: jest.fn().mockResolvedValue(undefined),
      })),
      transaction: jest.fn(async (work: (tx: typeof manager) => unknown) => work(manager)),
    };
    users = { findActiveById: jest.fn().mockResolvedValue({ id: 'user-1' }) };
    permissions = { hasPermission: jest.fn().mockResolvedValue(true) };
    queue = {
      getJob: jest.fn().mockResolvedValue(null),
      add: jest.fn().mockResolvedValue(undefined),
    };
    service = new AiWorkspaceService(
      db as unknown as DataSource,
      {} as never,
      {} as never,
      permissions as never,
      users as never,
      {} as never,
      queue as unknown as Queue,
    );
  });

  it('requeues the same run while preserving its original question and filters', async () => {
    const result = await service.regenerate(run.id, 'user-1');

    expect(runRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'run-1',
        conversationId: 'conversation-1',
        ownerId: 'user-1',
        question: '请总结这个客户的跟进情况',
        filters: { analysisType: 'customer', analysisId: 'customer-1' },
        status: 'QUEUED',
        answer: '',
        evidence: [],
        steps: [],
        verified: false,
        cancelRequested: false,
        providerId: null,
        model: null,
        retrievalMs: null,
        errorCode: null,
      }),
    );
    expect(result.status).toBe('QUEUED');
    expect(result.question).toBe('请总结这个客户的跟进情况');
    expect(result.filters).toEqual({ analysisType: 'customer', analysisId: 'customer-1' });
    expect(queue.add).toHaveBeenCalledWith(
      'run',
      { id: 'run-1' },
      expect.objectContaining({
        attempts: 1,
        removeOnComplete: true,
        removeOnFail: 100,
      }),
    );
    expect(queue.add.mock.calls[0][2].jobId).not.toBe('run-1');
    expect(operationRepository.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ai.run.regenerated',
        resourceType: 'ai_run',
        resourceId: 'run-1',
        summary: '重新生成 AI 回答',
      }),
    );
  });

  it('rejects regeneration while the run is still processing', async () => {
    run.status = 'RUNNING';

    await expect(service.regenerate(run.id, 'user-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(runRepository.save).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('rejects regeneration for an older run in the conversation', async () => {
    runRepository.findOne
      .mockResolvedValueOnce(run)
      .mockResolvedValueOnce({ ...run, id: 'newer-run' });

    await expect(service.regenerate(run.id, 'user-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(runRepository.save).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('rejects regeneration when a task draft is already attached to the answer', async () => {
    draftRepository.countBy.mockResolvedValue(1);

    await expect(service.regenerate(run.id, 'user-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(runRepository.save).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('does not expose a run owned by another user', async () => {
    runRepository.findOne.mockResolvedValue(null);

    await expect(service.regenerate(run.id, 'another-user')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(runRepository.save).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
  });
});
