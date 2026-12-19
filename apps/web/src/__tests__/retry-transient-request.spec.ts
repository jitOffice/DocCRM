import { describe, expect, it, vi } from 'vitest';
import { retryTransientRequest } from '@/utils/retry-transient-request';

describe('retryTransientRequest', () => {
  it('retries a transient request failure and returns the recovered response', async () => {
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce({ status: 502 })
      .mockResolvedValue('customers');
    const result = await retryTransientRequest(
      operation,
      (cause) => (cause as { status?: number }).status === 502,
      [0],
    );

    expect(result).toBe('customers');
    expect(operation).toHaveBeenCalledTimes(2);
  });

  it('does not retry a non-transient business or permission error', async () => {
    const failure = { status: 403 };
    const operation = vi.fn<() => Promise<string>>().mockRejectedValue(failure);

    await expect(
      retryTransientRequest(
        operation,
        (cause) => (cause as { status?: number }).status === 502,
        [0, 0],
      ),
    ).rejects.toBe(failure);
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it('stops after the configured number of transient retries', async () => {
    const failure = { status: 503 };
    const operation = vi.fn<() => Promise<string>>().mockRejectedValue(failure);

    await expect(
      retryTransientRequest(
        operation,
        (cause) => (cause as { status?: number }).status === 503,
        [0, 0],
      ),
    ).rejects.toBe(failure);
    expect(operation).toHaveBeenCalledTimes(3);
  });
});
