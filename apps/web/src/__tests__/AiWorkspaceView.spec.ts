import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import type { AiEvidence, AiRun } from '@/services/ai';
import AiWorkspaceView from '@/views/ai/AiWorkspaceView.vue';

const mocks = vi.hoisted(() => ({
  availability: vi.fn(),
  conversations: vi.fn(),
  tools: vi.fn(),
  runs: vi.fn(),
  drafts: vi.fn(),
  regenerate: vi.fn(),
  createTask: vi.fn(),
  suggestTask: vi.fn(),
}));

vi.mock('@/services/ai', () => ({
  aiApi: {
    availability: mocks.availability,
    conversations: mocks.conversations,
    tools: mocks.tools,
    runs: mocks.runs,
    drafts: mocks.drafts,
    regenerate: mocks.regenerate,
    createTask: mocks.createTask,
    suggestTask: mocks.suggestTask,
  },
  AI_ERROR_LABELS: {},
}));

vi.mock('@/services/local-documents', () => ({
  localDocumentsApi: { chunks: vi.fn() },
}));

const ButtonStub = {
  props: ['disabled', 'loading', 'size', 'variant'],
  template: '<button :disabled="disabled"><slot /></button>',
};
const TagStub = { template: '<span><slot /></span>' };
const AlertStub = {
  props: ['message'],
  template: '<div class="alert-stub">{{ message }}<slot /></div>',
};
const SlotStub = { template: '<div><slot /></div>' };
const FormDialogStub = {
  name: 'FormDialog',
  props: ['visible', 'title', 'busy', 'width', 'confirmText'],
  emits: ['update:visible', 'confirm'],
  template: '<div class="form-dialog-stub"><slot /></div>',
};

const evidence = (ref: string, chunkId: string, ordinal: number): AiEvidence => ({
  ref,
  sourceType: 'document',
  documentId: 'doc-1',
  chunkId,
  ordinal,
  name: '年度服务合同.docx',
  locator: '第 ' + ordinal + ' 段',
  version: 1,
  businessType: 'contract',
  businessId: 'contract-1',
});

function makeRun(status: AiRun['status']): AiRun {
  return {
    id: 'run-1',
    conversationId: 'conversation-1',
    question: '合同有哪些付款约定？',
    status,
    answer:
      status === 'COMPLETED'
        ? '### 事实\\n- 合同约定分期付款 [E2]。\\n### 推断\\n- 应关注付款节点 [E3]。\\n### 建议\\n- 核对付款凭证 [E1]。'
        : '正在生成尚未完成的回答 [E1]。',
    evidence: [
      evidence('E1', 'chunk-1', 12),
      evidence('E2', 'chunk-1', 12),
      evidence('E3', 'chunk-2', 28),
    ],
    steps: [
      { tool: 'documents.search', label: '按业务权限检索证据', status: 'SUCCESS', count: 2 },
      { tool: 'model.answer', label: '模型结合证据生成回答', status: 'RUNNING' },
    ],
    model: 'deepseek-chat',
    verified: status === 'COMPLETED',
    retrievalMs: 150,
    errorCode: null,
    createdAt: '2026-11-19T03:00:00.000Z',
  };
}

async function mountWorkspace(
  run: AiRun,
  historyRuns: AiRun[] = [run],
  availableTools: string[] = [],
) {
  mocks.availability.mockResolvedValue({ ready: true, model: 'deepseek-chat' });
  mocks.conversations.mockResolvedValue({
    items: [{ id: 'conversation-1', title: '合同问答', createdAt: '2026-11-19T03:00:00.000Z' }],
    total: 1,
  });
  mocks.tools.mockResolvedValue(
    availableTools.map((name) => ({ name, label: name, writesBusiness: true })),
  );
  mocks.runs.mockResolvedValue({ items: historyRuns, total: historyRuns.length });
  mocks.drafts.mockResolvedValue({ items: [] });

  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/ai', component: { template: '<div />' } },
      { path: '/crm/tasks', component: { template: '<div />' } },
    ],
  });
  await router.push('/ai?conversationId=conversation-1');
  await router.isReady();

  const wrapper = mount(AiWorkspaceView, {
    global: {
      plugins: [router],
      stubs: {
        AppPageHeader: SlotStub,
        't-button': ButtonStub,
        't-tag': TagStub,
        't-alert': AlertStub,
        't-space': SlotStub,
        't-drawer': SlotStub,
        't-textarea': SlotStub,
        't-input': SlotStub,
        't-loading': SlotStub,
        't-select': SlotStub,
        't-option': SlotStub,
        't-input-number': SlotStub,
        't-checkbox': SlotStub,
        't-form': SlotStub,
        't-form-item': SlotStub,
        't-date-picker': SlotStub,
        FormDialog: FormDialogStub,
      },
    },
  });
  await flushPromises();
  return wrapper;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.suggestTask.mockRejectedValue(new Error('AI 暂时无法生成任务建议'));
});

describe('AI answer and evidence presentation timing', () => {
  it('keeps answer and evidence hidden while the run is still processing', async () => {
    const wrapper = await mountWorkspace(makeRun('RUNNING'));

    expect(wrapper.find('.ai-process').exists()).toBe(true);
    expect(wrapper.find('.ai-generating').exists()).toBe(true);
    expect(wrapper.find('.ai-answer-card').exists()).toBe(false);
    expect(wrapper.find('.ai-evidence-panel').exists()).toBe(false);

    wrapper.unmount();
  });

  it('shows the completed answer and grouped, deduplicated evidence together', async () => {
    const wrapper = await mountWorkspace(makeRun('COMPLETED'));

    expect(wrapper.find('.ai-answer-card').exists()).toBe(true);
    expect(wrapper.find('.ai-evidence-panel').exists()).toBe(true);
    expect(wrapper.findAll('.ai-evidence-item')).toHaveLength(1);
    expect(wrapper.findAll('.ai-evidence-item__action')).toHaveLength(1);
    expect(wrapper.find('.ai-evidence-panel').text()).toContain('1 份资料');
    expect(wrapper.find('.ai-evidence-panel').text()).not.toContain('E1');
    expect(wrapper.find('.ai-evidence-panel').text()).not.toContain('第 12 段');
    expect(wrapper.find('.ai-answer-card').text()).toContain('[E1]');
    expect(wrapper.find('.ai-answer-card').text()).not.toContain('[E2]');

    wrapper.unmount();
  });

  it('collapses the whole retrieval area including the analysis selector by default', async () => {
    const wrapper = await mountWorkspace(makeRun('RUNNING'));

    expect(wrapper.find('.ai-filter-panel .ai-analysis-selector').exists()).toBe(true);
    expect(wrapper.find('.ai-business-filter').exists()).toBe(false);
    const summary = wrapper.find('.ai-filter-panel summary');
    expect(summary.text()).toContain('检索选项');
    expect(summary.text()).toContain('分析对象');
    expect(wrapper.find('.ai-filter-panel').attributes('open')).toBeUndefined();

    wrapper.unmount();
  });

  it('translates legacy answer headings and CRM enum values for business users', async () => {
    const run = makeRun('COMPLETED');
    run.answer = [
      '### 事实',
      '- 客户状态 ACTIVE，最近通过 CALL 沟通。[E1]',
      '### 推断',
      '- 当前需要继续确认需求。[E2]',
      '### 建议',
      '- 尽快联系客户。[E3]',
    ].join('\n');
    const wrapper = await mountWorkspace(run);

    expect(wrapper.findAll('.ai-section h3').map((node) => node.text())).toEqual([
      '已核实的信息',
      '分析判断',
      '下一步建议',
    ]);
    expect(wrapper.find('.ai-answer-card').text()).toContain('正常跟进');
    expect(wrapper.find('.ai-answer-card').text()).toContain('电话沟通');
    expect(wrapper.find('.ai-answer-card').text()).not.toContain('ACTIVE');
    expect(wrapper.find('.ai-answer-card').text()).not.toContain('CALL');

    wrapper.unmount();
  });

  it('copies the complete user-facing answer, including translated section titles', async () => {
    const run = makeRun('COMPLETED');
    run.answer = [
      '### 事实',
      '- 合同约定分期付款。[E1]',
      '### 推断',
      '- 应关注付款节点。[E2]',
      '### 建议',
      '- 核对付款凭证。[E3]',
    ].join('\n');
    const wrapper = await mountWorkspace(run);
    const writeText = vi.fn().mockResolvedValue(undefined);
    const previousClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    await wrapper.find('button[aria-label="复制回答"]').trigger('click');
    await flushPromises();

    expect(writeText).toHaveBeenCalledTimes(1);
    const copied = writeText.mock.calls[0][0] as string;
    expect(copied).toContain('### 已核实的信息');
    expect(copied).toContain('### 分析判断');
    expect(copied).toContain('### 下一步建议');
    expect(copied).not.toContain('分析结果');
    expect(copied).not.toContain('复制回答');

    if (previousClipboard) Object.defineProperty(navigator, 'clipboard', previousClipboard);
    else Reflect.deleteProperty(navigator, 'clipboard');
    wrapper.unmount();
  });

  it('shows copy on historical answers but only shows regenerate on the latest answer', async () => {
    const older = { ...makeRun('COMPLETED'), id: 'run-older', question: '旧问题' };
    const latest = makeRun('COMPLETED');
    const wrapper = await mountWorkspace(latest, [older, latest]);

    expect(wrapper.findAll('button[aria-label="复制回答"]')).toHaveLength(2);
    expect(wrapper.findAll('button[aria-label="重新说"]')).toHaveLength(1);

    wrapper.unmount();
  });

  it('regenerates the latest answer in the same run and keeps it in the current conversation', async () => {
    const original = makeRun('COMPLETED');
    const queued: AiRun = {
      ...original,
      status: 'QUEUED',
      answer: '',
      evidence: [],
      steps: [],
      verified: false,
      errorCode: null,
    };
    mocks.regenerate.mockResolvedValue(queued);
    const wrapper = await mountWorkspace(original);

    await wrapper.find('button[aria-label="重新说"]').trigger('click');
    await flushPromises();

    expect(mocks.regenerate).toHaveBeenCalledWith(original.id);
    expect(wrapper.find('.ai-generating').exists()).toBe(true);
    expect(wrapper.find('.ai-answer-card').exists()).toBe(false);

    wrapper.unmount();
  });
});

describe('AI workspace direct task creation', () => {
  function runWithCustomer(): AiRun {
    const run = makeRun('COMPLETED');
    run.filters = { analysisType: 'customer', analysisId: 'customer-1' };
    run.evidence.push({
      ...evidence('E4', 'chunk-1', 4),
      sourceType: 'business',
      businessType: 'customer',
      businessId: 'customer-1',
      name: '示例客户',
    });
    return run;
  }

  function suggestionFixture() {
    return {
      suggestionId: 'suggestion-1',
      runId: 'run-1',
      conversationId: 'conversation-1',
      generatedAt: '2026-11-23T02:00:00.000Z',
      model: 'deepseek-chat',
      name: '确认采购计划与需求调研进展',
      customerId: 'customer-1',
      customerName: '示例客户',
      reason: '当前分析显示需求调研尚未完成。',
      goal: '确认客户需求调研进展和后续采购安排。',
      executionSteps: ['核实需求调研完成情况。'],
      completionCriteria: '形成客户反馈记录并明确下一步行动。',
      priority: 'HIGH',
      priorityReason: '证据显示采购节点临近。',
      evidenceRefs: ['E4'],
      description:
        '跟进目标：确认客户需求调研进展和后续采购安排。\n\n执行事项：\n1. 核实需求调研完成情况。\n\n完成标准：形成客户反馈记录并明确下一步行动。',
      evidence: [],
      similarTasks: [],
    };
  }

  it('shows the direct task entry and opens the new follow-up task dialog', async () => {
    const wrapper = await mountWorkspace(runWithCustomer(), undefined, ['tasks.draft']);
    const button = wrapper.findAll('button').find((node) => node.text().includes('生成跟进任务'));
    expect(button).toBeTruthy();
    expect(wrapper.text()).not.toContain('生成跟进任务草稿');

    await button!.trigger('click');
    await flushPromises();

    const dialog = wrapper.findComponent(FormDialogStub);
    expect(dialog.props('visible')).toBe(true);
    expect(dialog.props('title')).toBe('新建跟进任务');
    expect(dialog.props('confirmText')).toBe('保存任务');
    expect(wrapper.text()).toContain('请核对任务信息，保存后将自动加入任务管理。');
    expect(wrapper.text()).not.toContain('保存草稿不会创建正式 CRM 任务');

    wrapper.unmount();
  });

  it('creates the formal task directly and navigates to the created record', async () => {
    mocks.createTask.mockResolvedValue({ taskId: 'task-1', reused: false });
    const run = runWithCustomer();
    const wrapper = await mountWorkspace(run, undefined, ['tasks.draft']);
    const button = wrapper.findAll('button').find((node) => node.text().includes('生成跟进任务'));
    await button!.trigger('click');
    await flushPromises();

    wrapper.findComponent(FormDialogStub).vm.$emit('confirm');
    await flushPromises();

    expect(mocks.createTask).toHaveBeenCalledWith(
      run.id,
      expect.objectContaining({
        name: '跟进示例客户',
        customerId: 'customer-1',
        priority: 'MEDIUM',
        requestKey: expect.stringMatching(/^[A-Za-z0-9_-]{8,64}$/),
      }),
    );
    expect(wrapper.findComponent(FormDialogStub).props('visible')).toBe(false);
    const router = wrapper.vm.$router;
    expect(router.currentRoute.value.path).toBe('/crm/tasks');
    expect(router.currentRoute.value.query.recordId).toBe('task-1');

    wrapper.unmount();
  });

  it('keeps the dialog and entered values when direct creation fails', async () => {
    mocks.createTask.mockRejectedValue(new Error('关联客户必须来自本次 AI 分析已授权的客户资料'));
    const wrapper = await mountWorkspace(runWithCustomer(), undefined, ['tasks.draft']);
    const button = wrapper.findAll('button').find((node) => node.text().includes('生成跟进任务'));
    await button!.trigger('click');
    await flushPromises();

    wrapper.findComponent(FormDialogStub).vm.$emit('confirm');
    await flushPromises();

    const dialog = wrapper.findComponent(FormDialogStub);
    expect(dialog.props('visible')).toBe(true);
    expect(wrapper.text()).toContain('关联客户必须来自本次 AI 分析已授权的客户资料');
    expect(wrapper.vm.$router.currentRoute.value.path).toBe('/ai');

    wrapper.unmount();
  });

  it('auto-fills the dialog from a structured AI suggestion and reuses its provenance id', async () => {
    mocks.suggestTask.mockResolvedValue({
      suggestionId: 'suggestion-1',
      runId: 'run-1',
      conversationId: 'conversation-1',
      generatedAt: '2026-11-23T02:00:00.000Z',
      model: 'deepseek-chat',
      name: '确认采购计划与需求调研进展',
      customerId: 'customer-1',
      customerName: '示例客户',
      reason: '当前分析显示需求调研尚未完成。',
      goal: '确认客户需求调研进展和后续采购安排。',
      executionSteps: ['核实需求调研完成情况。', '联系客户确认采购计划。'],
      completionCriteria: '形成客户反馈记录并明确下一步行动。',
      priority: 'HIGH',
      priorityReason: '证据显示采购节点临近。',
      evidenceRefs: ['E4'],
      description:
        '跟进目标：确认客户需求调研进展和后续采购安排。\n\n执行事项：\n1. 核实需求调研完成情况。\n2. 联系客户确认采购计划。\n\n完成标准：形成客户反馈记录并明确下一步行动。',
      evidence: [],
      similarTasks: [],
    });
    mocks.createTask.mockResolvedValue({ taskId: 'task-2', reused: false });
    const run = runWithCustomer();
    const wrapper = await mountWorkspace(run, undefined, ['tasks.draft']);
    const button = wrapper.findAll('button').find((node) => node.text().includes('生成跟进任务'));
    await button!.trigger('click');
    await flushPromises();

    expect(mocks.suggestTask).toHaveBeenCalledWith(run.id);
    expect(wrapper.text()).toContain('任务内容已根据 AI 分析建议填写，请核对后保存。');
    expect(wrapper.text()).toContain('AI 来源');
    expect(wrapper.text()).not.toContain('suggestion-1');

    wrapper.findComponent(FormDialogStub).vm.$emit('confirm');
    await flushPromises();

    expect(mocks.createTask).toHaveBeenCalledWith(
      run.id,
      expect.objectContaining({
        suggestionId: 'suggestion-1',
        name: '确认采购计划与需求调研进展',
        customerId: 'customer-1',
        priority: 'HIGH',
        description: expect.stringContaining('完成标准：'),
      }),
    );
    wrapper.unmount();
  });

  it('auto-hides the AI success alert after three seconds and keeps the info alert', async () => {
    vi.useFakeTimers();
    try {
      mocks.suggestTask.mockResolvedValue(suggestionFixture());
      const wrapper = await mountWorkspace(runWithCustomer(), undefined, ['tasks.draft']);
      const open = wrapper.findAll('button').find((node) => node.text().includes('生成跟进任务'));
      await open!.trigger('click');
      await flushPromises();

      expect(wrapper.text()).toContain('任务内容已根据 AI 分析建议填写，请核对后保存。');
      expect(wrapper.text()).toContain('请核对任务信息，保存后将自动加入任务管理。');

      vi.advanceTimersByTime(2999);
      await flushPromises();
      expect(wrapper.text()).toContain('任务内容已根据 AI 分析建议填写，请核对后保存。');

      vi.advanceTimersByTime(1);
      await flushPromises();
      expect(wrapper.text()).not.toContain('任务内容已根据 AI 分析建议填写，请核对后保存。');
      expect(wrapper.text()).toContain('请核对任务信息，保存后将自动加入任务管理。');
      expect(wrapper.text()).toContain('AI 来源');

      wrapper.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears the previous success timer when the dialog is closed and reopened', async () => {
    vi.useFakeTimers();
    try {
      mocks.suggestTask.mockResolvedValue(suggestionFixture());
      const wrapper = await mountWorkspace(runWithCustomer(), undefined, ['tasks.draft']);
      const open = wrapper.findAll('button').find((node) => node.text().includes('生成跟进任务'));
      await open!.trigger('click');
      await flushPromises();

      vi.advanceTimersByTime(1000);
      wrapper.findComponent(FormDialogStub).vm.$emit('update:visible', false);
      await flushPromises();
      expect(wrapper.text()).not.toContain('任务内容已根据 AI 分析建议填写，请核对后保存。');

      await open!.trigger('click');
      await flushPromises();
      expect(wrapper.text()).toContain('任务内容已根据 AI 分析建议填写，请核对后保存。');

      vi.advanceTimersByTime(2001);
      await flushPromises();
      expect(wrapper.text()).toContain('任务内容已根据 AI 分析建议填写，请核对后保存。');

      vi.advanceTimersByTime(999);
      await flushPromises();
      expect(wrapper.text()).not.toContain('任务内容已根据 AI 分析建议填写，请核对后保存。');

      wrapper.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a safe manual fallback when AI suggestion generation fails', async () => {
    const wrapper = await mountWorkspace(runWithCustomer(), undefined, ['tasks.draft']);
    const button = wrapper.findAll('button').find((node) => node.text().includes('生成跟进任务'));
    await button!.trigger('click');
    await flushPromises();

    expect(wrapper.text()).not.toContain('任务内容已根据 AI 分析建议填写，请核对后保存。');
    expect(wrapper.text()).toContain('AI 暂时无法生成任务建议');
    expect(wrapper.text()).toContain('保存后不会把手工内容标记为 AI 已验证建议');
    wrapper.findComponent(FormDialogStub).vm.$emit('confirm');
    await flushPromises();
    const body = mocks.createTask.mock.calls[0][1] as Record<string, unknown>;
    expect(body.suggestionId).toBeUndefined();
    wrapper.unmount();
  });

  it('warns about a similar open task but still allows the user to continue creating', async () => {
    mocks.suggestTask.mockResolvedValue({
      suggestionId: 'suggestion-2',
      runId: 'run-1',
      conversationId: 'conversation-1',
      generatedAt: '2026-11-23T02:00:00.000Z',
      model: 'deepseek-chat',
      name: '确认采购计划与需求调研进展',
      customerId: 'customer-1',
      customerName: '示例客户',
      reason: '当前分析显示需求调研尚未完成。',
      goal: '确认客户需求调研进展和后续采购安排。',
      executionSteps: ['核实需求调研完成情况。'],
      completionCriteria: '形成客户反馈记录。',
      priority: 'MEDIUM',
      priorityReason: null,
      evidenceRefs: ['E4'],
      description:
        '跟进目标：确认需求调研进展。\n\n执行事项：\n1. 核实完成情况。\n\n完成标准：形成记录。',
      evidence: [],
      similarTasks: [
        {
          id: 'task-existing',
          name: '确认采购计划',
          status: 'TODO',
          dueAt: '2026-11-24T10:00:00.000Z',
          description: '',
          similarity: 1,
          reason: 'SAME_AI_SOURCE',
        },
      ],
    });
    mocks.createTask.mockResolvedValue({ taskId: 'task-3', reused: false });
    const wrapper = await mountWorkspace(runWithCustomer(), undefined, ['tasks.draft']);
    const open = wrapper.findAll('button').find((node) => node.text().includes('生成跟进任务'));
    await open!.trigger('click');
    await flushPromises();

    expect(wrapper.text()).toContain('该客户已有类似的待处理任务，是否查看已有任务？');
    const continueCreate = wrapper
      .findAll('button')
      .find((node) => node.text().includes('继续创建'));
    await continueCreate!.trigger('click');
    wrapper.findComponent(FormDialogStub).vm.$emit('confirm');
    await flushPromises();

    expect(mocks.createTask).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });
});
