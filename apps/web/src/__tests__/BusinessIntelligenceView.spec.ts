import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import BusinessIntelligenceView from '@/views/ai/BusinessIntelligenceView.vue';

const mocks = vi.hoisted(() => ({
  businessOptions: vi.fn(),
  businessSnapshot: vi.fn(),
  ask: vi.fn(),
}));

vi.mock('@/services/ai', () => ({
  aiApi: {
    businessOptions: mocks.businessOptions,
    businessSnapshot: mocks.businessSnapshot,
    ask: mocks.ask,
  },
}));

vi.mock('@/utils/user-message', () => ({
  toUserMessage: (cause: unknown, fallback: string) =>
    cause instanceof Error && cause.message ? cause.message : fallback,
}));

const ButtonStub = {
  props: ['loading', 'variant'],
  emits: ['click'],
  template: '<button class="t-button-stub" @click="$emit(\'click\')"><slot /></button>',
};
const SelectStub = {
  props: {
    modelValue: [String, Number, Array, Object],
    value: [String, Number, Array, Object],
    options: { type: Array, default: () => [] },
    placeholder: String,
    disabled: Boolean,
    loading: Boolean,
    filterable: Boolean,
    filter: Function,
    clearable: Boolean,
    empty: String,
  },
  emits: ['update:modelValue', 'change', 'search', 'focus'],
  template: '<div class="t-select-stub"><span class="t-select-empty">{{ empty }}</span></div>',
};
const InputStub = {
  props: ['modelValue', 'placeholder', 'maxlength'],
  emits: ['update:modelValue'],
  template: '<input class="t-input-stub" :value="modelValue" />',
};
const CardStub = {
  props: ['title', 'bordered'],
  template:
    '<section class="t-card-stub"><header v-if="title" class="t-card-title">{{ title }}</header><slot /></section>',
};
const AlertStub = {
  props: ['message'],
  template: '<div class="t-alert-stub">{{ message }}</div>',
};
const SlotStub = { template: '<div><slot /></div>' };

function snapshot(id: string, name: string) {
  return {
    kind: 'customer',
    id,
    name,
    metrics: [],
    scopeNote: '仅基于当前授权记录',
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (cause: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function renderPage(query: Record<string, string> = {}) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/intelligence', component: { template: '<div />' } },
      { path: '/ai', component: { template: '<div />' } },
    ],
  });
  await router.push({ path: '/intelligence', query });
  await router.isReady();

  const wrapper = mount(BusinessIntelligenceView, {
    global: {
      plugins: [router],
      stubs: {
        AppPageHeader: SlotStub,
        't-alert': AlertStub,
        't-card': CardStub,
        't-select': SelectStub,
        't-input': InputStub,
        't-button': ButtonStub,
        't-table': SlotStub,
        't-tag': SlotStub,
      },
    },
  });
  await flushPromises();
  return { wrapper, router };
}

function recordSelect(wrapper: Awaited<ReturnType<typeof renderPage>>['wrapper']) {
  return wrapper.findAllComponents(SelectStub)[1];
}

async function searchRecords(
  wrapper: Awaited<ReturnType<typeof renderPage>>['wrapper'],
  term: string,
) {
  recordSelect(wrapper).vm.$emit('search', term);
  await vi.advanceTimersByTimeAsync(260);
  await flushPromises();
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  mocks.businessOptions.mockResolvedValue({
    items: [{ id: 'customer-1', name: '测试客户' }],
    total: 1,
  });
  mocks.businessSnapshot.mockResolvedValue(snapshot('customer-1', '测试客户'));
  mocks.ask.mockResolvedValue({ conversationId: 'conversation-1' });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('BusinessIntelligenceView business record selector', () => {
  it('renders only the business type selector and the searchable record selector', async () => {
    const { wrapper } = await renderPage();

    expect(wrapper.findAllComponents(SelectStub)).toHaveLength(2);
    expect(wrapper.text()).not.toContain('查找记录');
    expect(wrapper.findAll('.t-input-stub')).toHaveLength(0);
    expect(wrapper.findAllComponents(SelectStub)[1].props('filterable')).toBe(true);
    expect(wrapper.findAllComponents(SelectStub)[1].props('clearable')).toBe(true);

    wrapper.unmount();
  });

  it('loads authorized records when the record selector is opened', async () => {
    const { wrapper } = await renderPage();
    const record = recordSelect(wrapper);
    expect(record.props('options')).toContainEqual({ value: 'customer-1', label: '测试客户' });

    mocks.businessOptions.mockClear();
    record.vm.$emit('focus');
    await flushPromises();

    expect(mocks.businessOptions).toHaveBeenCalledWith('customer', '', expect.anything());

    wrapper.unmount();
  });

  it('debounces typing and uses server results beyond the initial page', async () => {
    const { wrapper } = await renderPage();
    mocks.businessOptions.mockImplementation((_kind: string, q: string) =>
      Promise.resolve(
        q
          ? { items: [{ id: 'far-1', name: '第二十一条客户' }], total: 1 }
          : { items: [{ id: 'customer-1', name: '测试客户' }], total: 1 },
      ),
    );

    recordSelect(wrapper).vm.$emit('search', '测');
    recordSelect(wrapper).vm.$emit('search', '测试');
    await vi.advanceTimersByTimeAsync(120);
    expect(mocks.businessOptions).toHaveBeenCalledTimes(1);

    await searchRecords(wrapper, '第二十一');

    expect(mocks.businessOptions).toHaveBeenLastCalledWith(
      'customer',
      '第二十一',
      expect.anything(),
    );
    expect(recordSelect(wrapper).props('options')).toContainEqual({
      value: 'far-1',
      label: '第二十一条客户',
    });

    wrapper.unmount();
  });

  it('waits for IME composition to end before searching', async () => {
    const { wrapper } = await renderPage();
    const control = wrapper.find('.intelligence-record-control');

    await control.trigger('compositionstart');
    recordSelect(wrapper).vm.$emit('search', '中');
    await vi.advanceTimersByTimeAsync(300);
    expect(mocks.businessOptions).toHaveBeenCalledTimes(1);

    recordSelect(wrapper).vm.$emit('search', '中文客户');
    await control.trigger('compositionend');
    await vi.advanceTimersByTimeAsync(260);
    await flushPromises();

    expect(mocks.businessOptions).toHaveBeenCalledTimes(2);
    expect(mocks.businessOptions).toHaveBeenLastCalledWith(
      'customer',
      '中文客户',
      expect.anything(),
    );

    wrapper.unmount();
  });

  it('forwards the selected business type when searching', async () => {
    const { wrapper } = await renderPage();
    const kindSelect = wrapper.findAllComponents(SelectStub)[0];
    kindSelect.vm.$emit('update:modelValue', 'lead');
    await nextTick();
    kindSelect.vm.$emit('change', 'lead');
    await flushPromises();

    await searchRecords(wrapper, '线索公司');

    expect(mocks.businessOptions).toHaveBeenLastCalledWith('lead', '线索公司', expect.anything());

    wrapper.unmount();
  });

  it('shows a readable message inside the selector when no record matches', async () => {
    mocks.businessOptions.mockResolvedValue({ items: [], total: 0 });
    const { wrapper } = await renderPage();

    expect(recordSelect(wrapper).props('empty')).toBe('没有找到匹配的业务记录');
    expect(wrapper.text()).not.toContain('未找到符合条件的业务记录');
    expect(wrapper.text()).toContain('选择客户，开始业务分析');

    wrapper.unmount();
  });

  it('shows the real request failure instead of an empty result', async () => {
    mocks.businessOptions.mockRejectedValue(new Error('网络连接失败，请稍后重试'));
    const { wrapper } = await renderPage();

    expect(recordSelect(wrapper).props('empty')).toBe('网络连接失败，请稍后重试');
    expect(wrapper.text()).toContain('网络连接失败，请稍后重试');
    expect(wrapper.text()).not.toContain('没有找到匹配的业务记录');

    wrapper.unmount();
  });

  it('shows a permission error instead of an empty result', async () => {
    mocks.businessOptions.mockRejectedValue(new Error('没有查看业务记录的权限'));
    const { wrapper } = await renderPage();

    expect(recordSelect(wrapper).props('empty')).toBe('没有查看业务记录的权限');
    expect(wrapper.text()).toContain('没有查看业务记录的权限');

    wrapper.unmount();
  });

  it('loads the snapshot immediately on selection and restores the empty state when cleared', async () => {
    const { wrapper } = await renderPage();

    recordSelect(wrapper).vm.$emit('change', 'customer-1');
    await flushPromises();

    expect(mocks.businessSnapshot).toHaveBeenCalledWith('customer', 'customer-1');
    expect(wrapper.text()).toContain('测试客户');
    expect(wrapper.text()).toContain('结合文档生成分析');

    recordSelect(wrapper).vm.$emit('change', undefined);
    await flushPromises();

    expect(wrapper.text()).toContain('选择客户，开始业务分析');
    expect(wrapper.text()).not.toContain('结合文档生成分析');

    wrapper.unmount();
  });

  it('does not load a snapshot when typing, focusing or clearing the query', async () => {
    const { wrapper } = await renderPage();

    recordSelect(wrapper).vm.$emit('focus');
    await flushPromises();
    recordSelect(wrapper).vm.$emit('search', '测试');
    await vi.advanceTimersByTimeAsync(260);
    await flushPromises();

    expect(mocks.businessSnapshot).not.toHaveBeenCalled();
    expect(wrapper.text()).not.toContain('结合文档生成分析');

    wrapper.unmount();
  });

  it('keeps only the latest result when earlier searches resolve late', async () => {
    const { wrapper } = await renderPage();
    const oldResult = deferred<{ items: { id: string; name: string }[]; total: number }>();
    const newResult = deferred<{ items: { id: string; name: string }[]; total: number }>();
    mocks.businessOptions.mockImplementation((_kind: string, q: string) =>
      q === '旧' ? oldResult.promise : newResult.promise,
    );

    recordSelect(wrapper).vm.$emit('search', '旧');
    await vi.advanceTimersByTimeAsync(260);
    recordSelect(wrapper).vm.$emit('search', '新');
    await vi.advanceTimersByTimeAsync(260);

    newResult.resolve({ items: [{ id: 'new-1', name: '新结果' }], total: 1 });
    await flushPromises();
    expect(recordSelect(wrapper).props('options')).toContainEqual({
      value: 'new-1',
      label: '新结果',
    });

    oldResult.resolve({ items: [{ id: 'old-1', name: '旧结果' }], total: 1 });
    await flushPromises();
    expect(recordSelect(wrapper).props('options')).toEqual([{ value: 'new-1', label: '新结果' }]);

    wrapper.unmount();
  });

  it('ignores stale responses after switching business type', async () => {
    const { wrapper } = await renderPage();
    const customerResult = deferred<{ items: { id: string; name: string }[]; total: number }>();
    const leadResult = deferred<{ items: { id: string; name: string }[]; total: number }>();
    mocks.businessOptions.mockImplementation((kind: string) =>
      kind === 'customer' ? customerResult.promise : leadResult.promise,
    );

    recordSelect(wrapper).vm.$emit('search', '旧客户');
    await vi.advanceTimersByTimeAsync(260);

    const kindSelect = wrapper.findAllComponents(SelectStub)[0];
    kindSelect.vm.$emit('update:modelValue', 'lead');
    await nextTick();
    kindSelect.vm.$emit('change', 'lead');
    await flushPromises();

    leadResult.resolve({ items: [{ id: 'lead-1', name: '新线索' }], total: 1 });
    await flushPromises();
    expect(recordSelect(wrapper).props('options')).toContainEqual({
      value: 'lead-1',
      label: '新线索',
    });

    customerResult.resolve({ items: [{ id: 'customer-1', name: '旧客户' }], total: 1 });
    await flushPromises();
    expect(recordSelect(wrapper).props('options')).toEqual([{ value: 'lead-1', label: '新线索' }]);

    wrapper.unmount();
  });

  it('cancels a pending debounce and ignores in-flight work on unmount', async () => {
    const { wrapper } = await renderPage();
    const pending = deferred<{ items: { id: string; name: string }[]; total: number }>();
    mocks.businessOptions.mockImplementation(() => pending.promise);

    recordSelect(wrapper).vm.$emit('search', '卸载');
    wrapper.unmount();
    await vi.advanceTimersByTimeAsync(300);
    pending.resolve({ items: [{ id: 'late-1', name: '迟到结果' }], total: 1 });
    await flushPromises();

    expect(mocks.businessOptions).toHaveBeenCalledTimes(1);
  });

  it('preloads a URL recordId with its name and keeps AI analysis working', async () => {
    mocks.businessOptions.mockResolvedValue({
      items: [{ id: 'other-1', name: '其他客户' }],
      total: 1,
    });
    mocks.businessSnapshot.mockResolvedValue(snapshot('url-1', 'URL 预选客户'));
    const { wrapper, router } = await renderPage({ kind: 'customer', recordId: 'url-1' });

    expect(mocks.businessSnapshot).toHaveBeenCalledWith('customer', 'url-1');
    expect(recordSelect(wrapper).props('options')).toContainEqual({
      value: 'url-1',
      label: 'URL 预选客户',
    });
    expect(wrapper.text()).toContain('URL 预选客户');

    const analyze = wrapper
      .findAll('.t-button-stub')
      .find((button) => button.text().includes('结合文档生成分析'));
    expect(analyze).toBeDefined();
    await analyze!.trigger('click');
    await flushPromises();

    expect(mocks.ask).toHaveBeenCalledWith(
      expect.any(String),
      undefined,
      expect.objectContaining({ analysisType: 'customer', analysisId: 'url-1' }),
    );
    expect(router.currentRoute.value.path).toBe('/ai');
    expect(router.currentRoute.value.query.conversationId).toBe('conversation-1');

    wrapper.unmount();
  });
});
