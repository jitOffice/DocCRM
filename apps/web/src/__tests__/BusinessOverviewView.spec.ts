import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import TDesign from 'tdesign-vue-next';
import BusinessOverviewView from '@/views/ai/BusinessOverviewView.vue';
import { closeoutApi, type Metric, type Overview } from '@/services/closeout';

vi.mock('@/services/closeout', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/closeout')>()),
  closeoutApi: { overview: vi.fn(), choices: vi.fn(), records: vi.fn() },
}));

const kinds = [
  'customer',
  'lead',
  'opportunity',
  'quote',
  'contract',
  'receipt',
  'payment',
  'delivery',
  'ticket',
  'success',
];
const metric = (count: number): Metric => ({ count });

function overview(): Overview {
  return {
    sections: Object.fromEntries(
      kinds.map((kind) => [
        kind,
        {
          authorized: true,
          totalVisible: 12,
          current: metric(3),
          previous: metric(1),
        },
      ]),
    ),
    generatedAt: '2026-11-18T08:00:00.000Z',
  };
}

async function render() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: { template: '<div />' } }],
  });
  const wrapper = mount(BusinessOverviewView, {
    attachTo: document.body,
    global: {
      plugins: [TDesign, router],
      stubs: {
        AppPageHeader: { template: '<div class="page-header-stub" />' },
      },
    },
  });
  await flushPromises();
  return { wrapper, router };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(closeoutApi.overview).mockResolvedValue(overview());
  vi.mocked(closeoutApi.choices).mockResolvedValue({
    owners: [],
    departments: [],
  });
  vi.mocked(closeoutApi.records).mockResolvedValue({ items: [], total: 0 });
});

describe('business overview masonry cards', () => {
  it('retains every business module and its filled header action and detail request', async () => {
    const { wrapper } = await render();
    const cards = wrapper.findAll('.overview-masonry__column > .t-card');
    expect(cards).toHaveLength(kinds.length);
    expect(cards.map((card) => card.attributes('data-business-kind'))).toEqual(kinds);
    expect(closeoutApi.overview).toHaveBeenCalledWith({});
    for (const card of cards) {
      const action = card.find('.t-card__actions .overview-card__action');
      expect(action.text()).toBe('查看业务明细');
      expect(action.classes()).toContain('t-button--theme-primary');
      expect(action.classes()).toContain('t-button--variant-base');
      expect(getComputedStyle(action.element).backgroundImage).toContain('linear-gradient');
      expect(getComputedStyle(action.element).color).toBe('rgb(255, 255, 255)');
      expect(card.find('.t-card__body .overview-card__action').exists()).toBe(false);
      expect(card.find('.kpi').text()).toBe('3');
      expect(card.text()).toContain('上一周期 1 · 差额 2 · 当前可见总量 12');
      await action.trigger('click');
      await flushPromises();
      expect(closeoutApi.records).toHaveBeenLastCalledWith(card.attributes('data-business-kind'), {
        page: 1,
        pageSize: 20,
      });
    }
    wrapper.unmount();
  });

  it('renders full metrics of different lengths, including conversion, funnel, balances and milestones', async () => {
    const data = overview();
    Object.assign(data.sections.lead.current, {
      converted: 2,
      conversionRate: 66.67,
    });
    Object.assign(data.sections.opportunity.current, {
      states: [{ state: 'WON', count: '2' }],
      amounts: [{ currency: 'CNY', amount: '12345.67' }],
      funnel: [{ stage: 'WON', currency: 'CNY', amount: '12345.67', count: '2' }],
    });
    Object.assign(data.sections.delivery.current, {
      completionRate: 50,
      milestones: [{ status: 'COMPLETED', count: '2', progress: '100' }],
    });
    data.sections.payment.current.balances = [
      { currency: 'CNY', outstanding: '800', overdue: '100' },
    ];
    data.sections.ticket.current.sla = {
      responseBreaches: '2',
      resolutionBreaches: '1',
    };
    data.sections.success.current.health = [{ health: 'HEALTHY', count: '3' }];
    data.sections.success.current.outcomes = [{ kind: 'RENEWAL', status: 'COMPLETED', count: '1' }];
    vi.mocked(closeoutApi.overview).mockResolvedValue(data);
    const { wrapper } = await render();
    const card = (kind: string) => wrapper.find(`[data-business-kind="${kind}"]`);
    expect(card('lead').text()).toContain('线索转化 2 条 · 转化率 66.67%');
    expect(card('opportunity').findAll('.bar')).toHaveLength(1);
    expect(card('opportunity').text()).toContain('¥12,345.67 · 2 笔');
    expect(card('delivery').text()).toContain('项目完成率 50%');
    expect(card('delivery').text()).toContain('2 项 · 平均进度 100%');
    expect(card('payment').text()).toContain('未收 ¥800.00 · 逾期 ¥100.00');
    expect(card('ticket').text()).toContain('响应超时 2 · 处理超时 1');
    expect(card('success').text()).toContain('3 位客户（周期内最新人工评估）');
    expect(card('success').text()).toContain('1 条');
    wrapper.unmount();
  });

  it('keeps unauthorized cards in their position without accessing missing metrics or showing actions', async () => {
    const data = overview();
    data.sections.payment = {
      authorized: false,
    } as Overview['sections'][string];
    vi.mocked(closeoutApi.overview).mockResolvedValue(data);
    const { wrapper } = await render();
    const card = wrapper.find('[data-business-kind="payment"]');
    expect(card.text()).toContain('未授权，无法查看此业务指标');
    expect(card.find('.overview-card__action').exists()).toBe(false);
    expect(card.find('.kpi').exists()).toBe(false);
    expect(wrapper.findAll('[data-business-kind]')).toHaveLength(10);
    wrapper.unmount();
  });

  it('keeps record links navigating to the original business detail', async () => {
    vi.mocked(closeoutApi.records).mockResolvedValue({
      items: [{ id: 'opportunity-1', name: '真实商机明细', createdAt: '2026-11-18' }],
      total: 1,
    });
    const { wrapper, router } = await render();
    await wrapper
      .find('[data-business-kind="opportunity"] .overview-card__action')
      .trigger('click');
    await flushPromises();
    const link = document.body.querySelector<HTMLAnchorElement>('.t-drawer article .t-link');
    expect(link?.textContent).toBe('真实商机明细');
    link?.click();
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/crm/opportunities');
    expect(router.currentRoute.value.query).toEqual({
      recordId: 'opportunity-1',
    });
    wrapper.unmount();
  });
});
