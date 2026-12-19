import type { Queue } from 'bull';
import { QueueService } from './queue.module';

describe('QueueService JitWord expiry scheduling', () => {
  it('creates a delayed expiry job with a stable session-specific identifier', async () => {
    const systemQueue = {} as Queue;
    const jitwordQueue = {
      add: jest.fn().mockResolvedValue({ id: 'jitword-expire-session-1' }),
    } as unknown as Queue;
    const service = new QueueService(systemQueue, jitwordQueue);

    await expect(service.addJitwordExpiryJob('session-1', 86_400_000)).resolves.toBe(
      'jitword-expire-session-1',
    );
    expect(jitwordQueue.add).toHaveBeenCalledWith(
      'expire-session',
      { sessionId: 'session-1' },
      expect.objectContaining({
        jobId: 'jitword-expire-session-1',
        delay: 86_400_000,
        attempts: 10,
        backoff: { type: 'exponential', delay: 5000 },
      }),
    );
  });

  it('does not create a negative delayed-job duration for already-due sessions', async () => {
    const systemQueue = {} as Queue;
    const jitwordQueue = {
      add: jest.fn().mockResolvedValue({ id: 'jitword-expire-session-2' }),
    } as unknown as Queue;
    const service = new QueueService(systemQueue, jitwordQueue);

    await service.addJitwordExpiryJob('session-2', -1000);
    expect(jitwordQueue.add).toHaveBeenCalledWith(
      'expire-session',
      { sessionId: 'session-2' },
      expect.objectContaining({ delay: 0 }),
    );
  });
});
