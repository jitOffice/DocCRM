export async function retryTransientRequest<T>(
  operation: () => Promise<T>,
  shouldRetry: (cause: unknown) => boolean,
  delaysMs: readonly number[] = [350, 800],
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (cause) {
      if (attempt >= delaysMs.length || !shouldRetry(cause)) throw cause;
      await new Promise<void>((resolve) => setTimeout(resolve, delaysMs[attempt]));
    }
  }
}
