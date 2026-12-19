import { consumeCompletion } from './ai-transport';
import { isCustomerFollowUpQuestion, validCitations } from './ai-workspace.service';
import type { AiEvidence } from './ai-workspace.entity';
describe('bounded model transport and evidence checks', () => {
  it('decodes SSE across byte boundaries and accounts for usage', async () => {
    const encoded = new TextEncoder().encode(
      'data: ' +
        JSON.stringify({ choices: [{ delta: { content: '客户事实' }, finish_reason: null }] }) +
        '\r\n\r\ndata: ' +
        JSON.stringify({
          choices: [{ delta: {}, finish_reason: 'stop' }],
          usage: { prompt_tokens: 5, completion_tokens: 3 },
        }) +
        '\n\ndata: [DONE]\n\n',
    );
    const response = new Response(
      new ReadableStream({
        start(controller) {
          for (let i = 0; i < encoded.length; i += 2) controller.enqueue(encoded.slice(i, i + 2));
          controller.close();
        },
      }),
    );
    let text = '';
    const usage = await consumeCompletion(response, async (chunk) => {
      text += chunk;
    });
    expect(text).toBe('客户事实');
    expect(usage.promptTokens).toBe(5);
  });
  it('rejects truncated streams and redacts raw provider errors', async () => {
    await expect(
      consumeCompletion(
        new Response(
          'data: ' + JSON.stringify({ choices: [{ delta: { content: 'partial' } }] }) + '\n\n',
        ),
        async () => {},
      ),
    ).rejects.toThrow('INCOMPLETE_STREAM');
    await expect(consumeCompletion(new Response('private key', { status: 401 }))).rejects.toThrow(
      'PROVIDER_AUTH',
    );
  });
  it('requires an explicit customer selection for customer follow-up questions', () => {
    expect(isCustomerFollowUpQuestion('请梳理当前客户的跟进情况，并列出下一步待办。')).toBe(true);
    expect(isCustomerFollowUpQuestion('总结这个客户最近的沟通记录')).toBe(true);
    expect(isCustomerFollowUpQuestion('解释合同中的付款条款')).toBe(false);
  });
  it('requires real references and supports both legacy and user-friendly answer structures', () => {
    const evidence = [{ ref: 'E1' }] as AiEvidence[];
    expect(
      validCitations(
        '### 事实\n- 付款三十天。[E1]\n### 推断\n- 可能延迟。[E1]\n### 建议\n- 核对验收。[E1]',
        evidence,
      ),
    ).toBe(true);
    expect(
      validCitations(
        '### 客户当前情况\n- 客户正在沟通阶段。[E1]\n### 最近跟进\n- 昨日电话沟通。[E1]\n### 待办事项\n- 提交方案。[E1]\n### 下一步建议\n- 尽快联系客户。[E1]',
        evidence,
      ),
    ).toBe(true);
    expect(
      validCitations(
        '### 已核实的信息\n- 合同约定分期付款。[E1]\n### 分析判断\n- 需关注付款节点。[E1]\n### 下一步建议\n- 核对付款凭证。[E1]',
        evidence,
      ),
    ).toBe(true);
    expect(
      validCitations(
        '### 事实\n- 编造条款。[E99]\n### 推断\n- 无依据。\n### 建议\n- 自动审批。',
        evidence,
      ),
    ).toBe(false);
  });
});
