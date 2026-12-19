export class AiTransportError extends Error {
  constructor(
    readonly code: string,
    readonly retryable = false,
  ) {
    super(code);
  }
}
export interface AiUsage {
  promptTokens: number | null;
  completionTokens: number | null;
  finishReason: string | null;
}
export interface AiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}
function tokens(value: unknown) {
  return Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= 2_000_000_000
    ? Number(value)
    : null;
}

export async function consumeCompletion(
  response: Response,
  onText?: (text: string) => Promise<void>,
): Promise<AiUsage> {
  if (!response.ok) {
    await response.body?.cancel();
    throw new AiTransportError(
      response.status === 401 || response.status === 403
        ? 'PROVIDER_AUTH'
        : response.status === 429
          ? 'PROVIDER_RATE_LIMIT'
          : 'PROVIDER_HTTP_ERROR',
      [429, 502, 503, 504].includes(response.status),
    );
  }
  const usage: AiUsage = { promptTokens: null, completionTokens: null, finishReason: null };
  function readUsage(body: any) {
    if (body?.usage) {
      usage.promptTokens = tokens(body.usage.prompt_tokens);
      usage.completionTokens = tokens(body.usage.completion_tokens);
    }
  }
  if (!response.body) throw new AiTransportError('EMPTY_RESPONSE');
  let bytes = 0;
  if (!onText) {
    let text = '';
    const decoder = new TextDecoder();
    for await (const chunk of response.body) {
      bytes += chunk.length;
      if (bytes > 2_000_000) throw new AiTransportError('RESPONSE_LIMIT');
      text += decoder.decode(chunk, { stream: true });
    }
    text += decoder.decode();
    let body: any;
    try {
      body = JSON.parse(text);
    } catch {
      throw new AiTransportError('INVALID_RESPONSE');
    }
    if (
      typeof body?.choices?.[0]?.message?.content !== 'string' ||
      !body.choices[0].message.content.trim()
    )
      throw new AiTransportError('EMPTY_RESPONSE');
    readUsage(body);
    usage.finishReason = body.choices[0].finish_reason || null;
    return usage;
  }
  let buffer = '';
  let event = '';
  let finished = false;
  let hasText = false;
  const decoder = new TextDecoder();
  const frame = async () => {
    const data = event;
    event = '';
    if (!data.trim()) return;
    if (data.trim() === '[DONE]') {
      finished = true;
      return;
    }
    let body: any;
    try {
      body = JSON.parse(data);
    } catch {
      throw new AiTransportError('INVALID_STREAM');
    }
    if (body.error) throw new AiTransportError('PROVIDER_STREAM_ERROR');
    readUsage(body);
    const choice = body?.choices?.[0];
    if (choice?.finish_reason) usage.finishReason = String(choice.finish_reason);
    const text = choice?.delta?.content;
    if (typeof text === 'string' && text) {
      hasText = true;
      await onText(text);
    }
  };
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > 2_000_000) throw new AiTransportError('RESPONSE_LIMIT');
    buffer += decoder.decode(chunk, { stream: true });
    if (buffer.length > 200_000) throw new AiTransportError('FRAME_LIMIT');
    let end: number;
    while ((end = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, end).replace(/\r$/, '');
      buffer = buffer.slice(end + 1);
      if (!line) await frame();
      else if (line.startsWith('data:')) event += (event ? '\n' : '') + line.slice(5).trimStart();
    }
  }
  buffer += decoder.decode();
  if (buffer.startsWith('data:')) event += buffer.slice(5).trim();
  await frame();
  if (!hasText) throw new AiTransportError('EMPTY_RESPONSE');
  if (!finished && !usage.finishReason) throw new AiTransportError('INCOMPLETE_STREAM');
  return usage;
}
