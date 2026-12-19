import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import type { CrmDashboard } from '@doccrm/shared';
import WorkspaceAnalyticsPanel from '@/components/crm/WorkspaceAnalyticsPanel.vue';

const dashboard = (overrides: Partial<CrmDashboard> = {}): CrmDashboard =>
  ({
    perspective: 'SELF',
    customerCount: 12,
    newCustomerCount: 2,
    leadCount: 9,
    followingLeadCount: 5,
    opportunityCount: 4,
    openAmount: '120000.00',
    wonAmount: '30000.00',
    wonCount: 1,
    taskCount: 4,
    overdueTaskCount: 1,
    funnel: [],
    monthlyTrends: [
      { month: '2026-06', customerCount: 1, leadCount: 2, opportunityCount: 0 },
      { month: '2026-07', customerCount: 2, leadCount: 1, opportunityCount: 1 },
      { month: '2026-08', customerCount: 0, leadCount: 3, opportunityCount: 1 },
      { month: '2026-09', customerCount: 3, leadCount: 0, opportunityCount: 0 },
      { month: '2026-10', customerCount: 2, leadCount: 1, opportunityCount: 1 },
      { month: '2026-11', customerCount: 4, leadCount: 2, opportunityCount: 1 },
    ],
    taskStatusDistribution: [
      { status: 'TODO', count: 2 },
      { status: 'IN_PROGRESS', count: 1 },
      { status: 'COMPLETED', count: 3 },
    ],
    leadSourceDistribution: [
      { source: '官网咨询', count: 5 },
      { source: '客户转介绍', count: 3 },
      { source: '行业活动', count: 1 },
    ],
    tasks: [],
    activities: [],
    unavailable: [],
    generatedAt: '2026-11-17T00:00:00.000Z',
    ...overrides,
  }) as CrmDashboard;

describe('WorkspaceAnalyticsPanel', () => {
  it('renders the real-data trend, task donut and lead-source ranking', () => {
    const wrapper = mount(WorkspaceAnalyticsPanel, {
      props: { dashboard: dashboard() },
    });

    expect(wrapper.text()).toContain('业务增长趋势');
    expect(wrapper.text()).toContain('任务状态分布');
    expect(wrapper.text()).toContain('线索来源分布');
    expect(wrapper.text()).toContain('官网咨询');
    expect(wrapper.text()).toContain('客户转介绍');
    expect(wrapper.findAll('polyline')).toHaveLength(3);
    expect(wrapper.find('svg[aria-label*="任务状态分布"]').exists()).toBe(true);

    const taskCard = wrapper.find('.workspace-chart-card--tasks');
    const taskLayout = taskCard.find('.workspace-donut-layout');
    expect(taskLayout.find('svg.workspace-donut').exists()).toBe(true);
    expect(taskLayout.find('ul.workspace-chart-legend-list').exists()).toBe(true);
    expect(taskLayout.element.children[0].classList.contains('workspace-donut')).toBe(true);
    expect(taskLayout.element.children[1].classList.contains('workspace-chart-legend-list')).toBe(
      true,
    );
  });

  it('shows the task execution overview using live status counts', () => {
    const wrapper = mount(WorkspaceAnalyticsPanel, {
      props: {
        dashboard: dashboard({
          taskStatusDistribution: [
            { status: 'TODO', count: 16 },
            { status: 'IN_PROGRESS', count: 1 },
            { status: 'COMPLETED', count: 3 },
            { status: 'CANCELLED', count: 4 },
          ],
        }),
      },
    });

    const taskCard = wrapper.find('.workspace-chart-card--tasks');
    expect(taskCard.text()).toContain('任务执行概览');
    expect(taskCard.text()).toContain('任务完成率');
    expect(taskCard.text()).toContain('15%');
    expect(taskCard.find('.workspace-task-metric--completed strong').text()).toBe('3');
    expect(
      taskCard.find('.workspace-task-metric:not(.workspace-task-metric--completed) strong').text(),
    ).toBe('17');
    expect(taskCard.find('[role="progressbar"]').attributes('aria-valuenow')).toBe('15');
  });

  it('does not turn unauthorized datasets into zero-valued charts', () => {
    const wrapper = mount(WorkspaceAnalyticsPanel, {
      props: {
        dashboard: dashboard({
          unavailable: ['lead', 'task'],
          monthlyTrends: [
            { month: '2026-11', customerCount: 2, leadCount: null, opportunityCount: 1 },
          ],
          taskStatusDistribution: null,
          leadSourceDistribution: null,
        }),
      },
    });

    expect(wrapper.text()).toContain('尚未获得任务数据权限');
    expect(wrapper.text()).toContain('尚未获得线索数据权限');
    expect(wrapper.text()).not.toContain('新增线索');
    expect(wrapper.findAll('polyline')).toHaveLength(2);
  });
});
