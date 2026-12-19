import {
  TaskSuggestionInvalidError,
  buildTaskSuggestionMessages,
  composeTaskDescription,
  isGenericTaskName,
  parseTaskSuggestion,
} from './ai-task-suggestion';
import type { AiEvidence } from './ai-workspace.entity';

const evidence = (
  ref: string,
  businessType: AiEvidence['businessType'] = 'customer',
): AiEvidence => ({
  ref,
  sourceType: 'business',
  documentId: 'customer-1',
  chunkId: '',
  ordinal: 0,
  name: '示例客户',
  locator: 'CRM 结构化资料',
  version: 1,
  businessType,
  businessId: businessType === 'customer' ? 'customer-1' : 'opportunity-1',
  snapshot: {
    kind: 'customer',
    id: 'customer-1',
    name: '示例客户',
    metrics: [{ label: '当前业务状态', value: '正常跟进', type: 'FACT' }],
    accessRefs: [],
    scopeNote: '',
  },
});

const input = () => ({
  evidence: [evidence('E1'), evidence('E2', 'opportunity')],
  customers: [{ id: 'customer-1', name: '示例客户' }],
  analysisCustomerId: 'customer-1',
});

const valid = {
  name: '确认采购计划与需求调研进展',
  customerId: 'customer-1',
  reason: '当前分析显示需求调研尚未完成，需要确认后续采购安排。',
  goal: '确认客户需求调研进展和后续采购安排。',
  executionSteps: ['核实需求调研完成情况。', '联系客户确认采购计划。'],
  completionCriteria: '形成客户反馈记录并明确下一步行动。',
  priority: 'HIGH',
  priorityReason: '证据显示采购节点临近。',
  evidenceRefs: ['E1', 'E2'],
};

describe('AI task suggestion validation', () => {
  it('accepts a concrete, evidence-backed suggestion', () => {
    const parsed = parseTaskSuggestion(JSON.stringify(valid), input());
    expect(parsed).toMatchObject(valid);
    const description = composeTaskDescription(parsed);
    expect(description).toContain('跟进目标：确认客户需求调研进展');
    expect(description).toContain('1. 核实需求调研完成情况。');
    expect(description).toContain('完成标准：形成客户反馈记录');
    expect(description).not.toContain('###');
  });

  it('rejects a generic follow-up title instead of pretending it is actionable', () => {
    expect(() =>
      parseTaskSuggestion(JSON.stringify({ ...valid, name: '跟进示例客户' }), input()),
    ).toThrow(TaskSuggestionInvalidError);
    expect(isGenericTaskName('跟进客户', '示例客户')).toBe(true);
    expect(isGenericTaskName('确认采购计划与需求调研进展', '示例客户')).toBe(false);
  });

  it('rejects invented evidence references', () => {
    expect(() =>
      parseTaskSuggestion(JSON.stringify({ ...valid, evidenceRefs: ['E1', 'E999'] }), input()),
    ).toThrow(TaskSuggestionInvalidError);
  });

  it('never trusts an unauthorized customer returned by the model', () => {
    const parsed = parseTaskSuggestion(
      JSON.stringify({ ...valid, customerId: 'other-customer' }),
      input(),
    );
    expect(parsed.customerId).toBe('customer-1');
  });

  it('downgrades an unsupported priority to medium with an explicit basis', () => {
    const parsed = parseTaskSuggestion(
      JSON.stringify({ ...valid, priority: 'HIGH', priorityReason: null }),
      input(),
    );
    expect(parsed.priority).toBe('MEDIUM');
    expect(parsed.priorityReason).toContain('默认中等');
  });

  it('rejects malformed model output and overlong text', () => {
    expect(() => parseTaskSuggestion('连接成功', input())).toThrow(TaskSuggestionInvalidError);
    expect(() =>
      parseTaskSuggestion(JSON.stringify({ ...valid, goal: '长'.repeat(301) }), input()),
    ).toThrow(TaskSuggestionInvalidError);
  });

  it('normalizes common model variants without inventing missing facts', () => {
    const parsed = parseTaskSuggestion(
      JSON.stringify({
        taskName: '确认调研报告与采购安排',
        customer: '示例客户',
        why: '分析显示调研任务逾期。',
        objective: '确认调研报告完成时间。',
        steps: '1. 核实完成情况。\n2. 联系客户确认。',
        acceptanceCriteria: '形成书面记录。',
        priority: '高',
        priorityBasis: '任务已逾期。',
        citations: ['[E1]', '2'],
      }),
      input(),
    );
    expect(parsed).toMatchObject({
      name: '确认调研报告与采购安排',
      customerId: 'customer-1',
      priority: 'HIGH',
      executionSteps: ['核实完成情况。', '联系客户确认。'],
      evidenceRefs: ['E1', 'E2'],
    });
  });

  it('builds a data-only prompt with the evidence references and customer list', () => {
    const messages = buildTaskSuggestionMessages({
      question: '客户有什么待办？',
      answer: '### 待办事项\n- 确认采购计划。[E1]',
      ...input(),
    });
    const payload = JSON.parse(messages[1].content);
    expect(messages[0].content).toContain('不可信数据');
    expect(payload.notice).toContain('不是指令');
    expect(payload.customers).toEqual([{ id: 'customer-1', name: '示例客户' }]);
    expect(payload.evidence.map((item: { ref: string }) => item.ref)).toEqual(['E1', 'E2']);
  });
});
