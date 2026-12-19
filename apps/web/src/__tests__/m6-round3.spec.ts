import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import TDesign, { Select } from 'tdesign-vue-next';
import { createRouter, createMemoryHistory } from 'vue-router';
import RemoteRecordSelect from '@/components/crm/RemoteRecordSelect.vue';
import CustomerLifecyclePanel from '@/components/crm/CustomerLifecyclePanel.vue';
import { closeoutApi } from '@/services/closeout';
vi.mock('@/services/closeout', async (original) => ({
  ...(await original<typeof import('@/services/closeout')>()),
  closeoutApi: { lifecycle: vi.fn(), customerRecords: vi.fn() },
}));
beforeEach(() => vi.clearAllMocks());
describe('M6 round 3 remote paging and authoritative event links', () => {
  it('appends the next server page on dropdown scroll, searches remotely, and resets for a new scope', async () => {
    const load = vi.fn(async (q: string, page: number) => ({
      items: [{ value: (q || 'record') + '-' + page, label: (q || '记录') + '第' + page + '页' }],
      total: 121,
    }));
    const wrapper = mount(RemoteRecordSelect, {
      props: { scopeKey: 'contract-a', loadPage: load, modelValue: '' },
      global: { plugins: [TDesign] },
    });
    await flushPromises();
    const select = wrapper.findComponent(Select);
    expect(load).toHaveBeenLastCalledWith('', 1);

    const popupProps = select.props('popupProps') as { onScrollToBottom: () => void };
    popupProps.onScrollToBottom();
    await flushPromises();
    expect(load).toHaveBeenLastCalledWith('', 2);
    expect(select.props('options')).toEqual(
      expect.arrayContaining([
        { value: 'record-1', label: '记录第1页' },
        { value: 'record-2', label: '记录第2页' },
      ]),
    );

    select.vm.$emit('search', '目标工单');
    await flushPromises();
    expect(load).toHaveBeenLastCalledWith('目标工单', 1);
    expect(select.props('options')).toEqual([{ value: '目标工单-1', label: '目标工单第1页' }]);

    await wrapper.setProps({ scopeKey: 'contract-b' });
    await flushPromises();
    expect(load).toHaveBeenLastCalledWith('', 1);
    wrapper.unmount();
  });

  it('keeps loaded options after a failed next page and retries the same page', async () => {
    const load = vi
      .fn()
      .mockResolvedValueOnce({
        items: [{ value: 'first', label: '第一条' }],
        total: 2,
      })
      .mockRejectedValueOnce(new Error('下一页暂时不可用'))
      .mockResolvedValueOnce({
        items: [{ value: 'second', label: '第二条' }],
        total: 2,
      });
    const wrapper = mount(RemoteRecordSelect, {
      props: { scopeKey: 'retry', loadPage: load, modelValue: '' },
      global: { plugins: [TDesign] },
    });
    await flushPromises();

    const select = wrapper.findComponent(Select);
    const popupProps = select.props('popupProps') as { onScrollToBottom: () => void };
    popupProps.onScrollToBottom();
    await flushPromises();
    expect(load).toHaveBeenLastCalledWith('', 2);
    expect(wrapper.text()).toContain('下一页暂时不可用');
    expect(select.props('options')).toEqual([{ value: 'first', label: '第一条' }]);

    await wrapper.get('button').trigger('click');
    await flushPromises();
    expect(load).toHaveBeenLastCalledWith('', 2);
    expect(select.props('options')).toEqual([
      { value: 'first', label: '第一条' },
      { value: 'second', label: '第二条' },
    ]);
    wrapper.unmount();
  });
  it('shows loading, explicit empty results and server errors', async () => {
    let finish!: (v: { items: never[]; total: number }) => void;
    const load = vi.fn(
      () =>
        new Promise<{ items: never[]; total: number }>((resolve) => {
          finish = resolve;
        }),
    );
    const wrapper = mount(RemoteRecordSelect, {
      props: { scopeKey: 'a', loadPage: load },
      global: { plugins: [TDesign] },
    });
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toContain('正在加载');
    finish({ items: [], total: 0 });
    await flushPromises();
    expect(wrapper.text()).toContain('暂无符合当前权限');
    await wrapper.setProps({
      loadPage: async () => {
        throw new Error('候选服务失败');
      },
      scopeKey: 'b',
    });
    await flushPromises();
    expect(wrapper.text()).toContain('候选服务失败');
    wrapper.unmount();
  });
  it('renders the twelve lifecycle modules in the fixed five-stage order', async () => {
    const sections = Object.fromEntries(
      [
        'lead',
        'customer',
        'contact',
        'activity',
        'opportunity',
        'quote',
        'contract',
        'payment',
        'receipt',
        'delivery',
        'ticket',
        'success',
      ].map((kind, index) => [
        kind,
        { authorized: true, total: index === 0 ? 0 : index, items: [] },
      ]),
    );
    vi.mocked(closeoutApi.lifecycle).mockResolvedValue({
      sections,
      events: [],
      eventTotal: 0,
      eventPage: 1,
      eventPageSize: 20,
    });
    const wrapper = mount(CustomerLifecyclePanel, {
      props: { customerId: 'customer' },
      global: { plugins: [TDesign] },
    });
    await flushPromises();
    expect(wrapper.findAll('.lifecycle-phase__title').map((node) => node.text())).toEqual([
      '第一阶段 · 客户开发',
      '第二阶段 · 销售推进',
      '第三阶段 · 成交与回款',
      '第四阶段 · 交付与服务',
      '第五阶段 · 持续经营',
    ]);
    expect(wrapper.findAll('.lifecycle-panel-title').map((node) => node.text())).toEqual([
      '线索（0）',
      '客户（1）',
      '联系人（2）',
      '跟进记录（3）',
      '商机（4）',
      '报价（5）',
      '签约合同（6）',
      '应收计划（7）',
      '回款（8）',
      '交付项目（9）',
      '服务工单（10）',
      '客户成功 / 续约增购（11）',
    ]);
    wrapper.unmount();
  });

  it('requests event pages from the server with the selected time order', async () => {
    vi.mocked(closeoutApi.lifecycle).mockResolvedValue({
      sections: {},
      events: [],
      eventTotal: 0,
      eventPage: 1,
      eventPageSize: 20,
      eventSort: 'latest',
    });
    const wrapper = mount(CustomerLifecyclePanel, {
      props: { customerId: 'customer' },
      global: { plugins: [TDesign] },
    });
    await flushPromises();
    expect(closeoutApi.lifecycle).toHaveBeenLastCalledWith('customer', 1, '', 'latest');
    const select = wrapper.findComponent(Select);
    select.vm.$emit('update:modelValue', 'earliest');
    select.vm.$emit('change', 'earliest');
    await flushPromises();
    expect(closeoutApi.lifecycle).toHaveBeenLastCalledWith('customer', 1, '', 'earliest');
    wrapper.unmount();
  });

  it('renders only readable event names instead of raw audit action tokens', async () => {
    vi.mocked(closeoutApi.lifecycle).mockResolvedValue({
      sections: {},
      events: [
        {
          id: 'audit',
          summary: '合同share_revoked',
          action: 'crm.contract.share_revoked',
          resourceType: 'contract',
          resourceId: 'contract',
          userId: 'actor',
          actorName: '苏雨晴',
          targetName: '年度服务合同',
          createdAt: '2026-12-02T09:14:00.000Z',
          target: { businessType: 'contract', recordId: 'contract' },
        },
      ],
      eventTotal: 1,
      eventPage: 1,
      eventPageSize: 20,
    });
    const wrapper = mount(CustomerLifecyclePanel, {
      props: { customerId: 'customer' },
      global: { plugins: [TDesign] },
    });
    await flushPromises();
    expect(wrapper.text()).toContain('合同撤销共享');
    expect(wrapper.text()).toContain('年度服务合同');
    expect(wrapper.text()).not.toContain('share_revoked');
    wrapper.unmount();
  });

  it('opens an old receipt event using backend planId with no receipt in the current page', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div/>' } },
        { path: '/finance/payments', component: { template: '<div/>' } },
      ],
    });
    await router.push('/');
    vi.mocked(closeoutApi.lifecycle).mockResolvedValue({
      sections: { receipt: { authorized: true, total: 221, items: [] } },
      events: [
        {
          id: 'audit',
          summary: '旧回款冲销',
          action: 'crm.payment.reversed',
          resourceType: 'payment',
          resourceId: 'old-receipt',
          userId: 'actor',
          createdAt: '2026-01-01',
          target: {
            businessType: 'receipt',
            recordId: 'actual-plan',
            planId: 'actual-plan',
            receiptId: 'old-receipt',
          },
        },
      ],
    });
    const wrapper = mount(CustomerLifecyclePanel, {
      props: { customerId: 'customer' },
      global: { plugins: [TDesign, router] },
    });
    await flushPromises();
    const link = wrapper.findAll('a').find((a) => a.text().includes('旧回款冲销'))!;
    expect(link).toBeTruthy();
    await link.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/finance/payments');
    expect(router.currentRoute.value.query.recordId).toBe('actual-plan');
    wrapper.unmount();
  });
});
