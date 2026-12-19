import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import Workspace from '@/views/WorkspaceView.vue';
import Panel from '@/components/crm/BusinessDashboardPanel.vue';
import { useAuthStore } from '@/stores/auth';
const dashboard = vi.hoisted(() => vi.fn());
vi.mock('@/services/crm', () => ({ crmApi: { dashboard } }));
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }));
describe('administrator workspace', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    dashboard.mockReset();
  });
  const record = {
    perspective: 'ALL',
    customerCount: 2,
    newCustomerCount: 1,
    leadCount: 1,
    followingLeadCount: 0,
    opportunityCount: 1,
    openAmount: '20.00',
    wonAmount: '100.10',
    wonCount: 1,
    taskCount: 1,
    overdueTaskCount: 0,
    funnel: [],
    tasks: [],
    activities: [],
    unavailable: [],
    generatedAt: '2026-11-16T00:00:00Z',
  };
  const stubs = {
    't-loading': { template: '<div><slot/></div>' },
    AppPageHeader: { template: '<div><slot name="actions"/></div>' },
    't-radio-group': { template: '<div><slot/></div>' },
    't-radio-button': { props: ['value'], template: '<span><slot/></span>' },
    't-select': {
      props: ['modelValue', 'options', 'disabled'],
      emits: ['update:modelValue'],
      template: `<select :value="modelValue" :disabled="disabled" @change="$emit('update:modelValue', $event.target.value)">
        <option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option>
      </select>`,
    },
  };
  it('uses server default perspective and displays ALL without configuration prompt or task creation', async () => {
    const auth = useAuthStore();
    auth.profile = {
      roles: [{ code: 'SYS_ADMIN' }],
      permissions: ['bi:overview:read'],
      dataScopes: [],
    } as any;
    dashboard.mockResolvedValue(record);
    const wrapper = mount(Workspace, { global: { stubs } });
    await flushPromises();
    expect(dashboard).toHaveBeenCalledWith(undefined);
    expect(wrapper.text()).toContain('全公司');
    expect(wrapper.text()).not.toContain('开始配置业务权限');
    expect(wrapper.find('.crm-workspace').classes()).not.toContain('crm-workspace--initial-loading');
    expect(wrapper.find('[aria-label="管理任务"]').exists()).toBe(false);
    wrapper.unmount();
  });
  it('centers the initial loading area in the workspace below the welcome banner', async () => {
    const auth = useAuthStore();
    auth.profile = {
      roles: [{ code: 'SYS_ADMIN' }],
      permissions: ['bi:overview:read'],
      dataScopes: [],
    } as any;
    dashboard.mockReturnValue(new Promise(() => {}));
    const wrapper = mount(Workspace, { global: { stubs } });
    await flushPromises();
    expect(wrapper.find('.crm-workspace').classes()).toContain('crm-workspace--initial-loading');
    expect(wrapper.find('.workspace-loading').exists()).toBe(true);
    expect(wrapper.find('.workspace-welcome').exists()).toBe(true);
    wrapper.unmount();
  });
  it('ordinary sales does not show an ALL selector', async () => {
    const auth = useAuthStore();
    auth.profile = { roles: [{ code: 'SALES' }], permissions: [], dataScopes: [] } as any;
    dashboard.mockResolvedValue({ ...record, perspective: 'SELF' });
    const wrapper = mount(Workspace, { global: { stubs } });
    await flushPromises();
    expect(wrapper.text()).not.toContain('全公司');
    wrapper.unmount();
  });
  it('renders exact currency amounts and all dashboard sections without business write actions', async () => {
    const business = {
      currencies: [
        {
          currency: 'CNY',
          opportunityAmount: '100.10',
          contractAmount: '200.00',
          receivedAmount: '30.00',
          overdueAmount: '170.00',
          outstandingAmount: '170.00',
          receivableAmount: '200.00',
          quoteAmount: '200.00',
          wonAmount: '100.10',
          lostAmount: '0.00',
          collectionRate: 15,
        },
      ],
      customerStatus: [],
      customerIndustry: [],
      contractStatus: [],
      ticketStatus: [],
      leadConversionRate: 100,
      delivery: { total: 1, active: 1, completed: 0, overdue: 1 },
      service: { total: 1, pending: 1, processing: 0, closed: 0, overdue: 1 },
      trends: [],
      departments: [],
      recent: [],
      unavailable: [],
      scopeNote: '真实数据库授权范围',
    };
    const wrapper = mount(Panel, {
      props: { dashboard: { ...record, business } as any },
      global: { stubs },
    });
    expect(wrapper.text()).toContain('¥100.10');
    const dashboardColumns = wrapper.findAll('.business-dashboard-column');
    expect(dashboardColumns).toHaveLength(2);
    expect(dashboardColumns[0].text()).toContain('客户状态分布');
    expect(dashboardColumns[0].text()).toContain('财务分析');
    expect(dashboardColumns[1].text()).toContain('客户行业分布');
    expect(dashboardColumns[1].text()).toContain('交付与服务');
    for (const label of [
      '经营核心指标',
      '经营趋势',
      '财务分析',
      '交付与服务',
      '部门业绩排名',
      '经营动态',
    ])
      expect(wrapper.text()).toContain(label);
    expect(wrapper.findAll('button')).toHaveLength(0);
    await wrapper.setProps({
      dashboard: {
        ...record,
        business: { ...business, currencies: [{ ...business.currencies[0], currency: 'USD' }] },
      } as any,
    });
    expect((wrapper.find('select').element as HTMLSelectElement).value).toBe('USD');
    expect(wrapper.text()).toContain('$100.10');
    wrapper.unmount();
  });
});
