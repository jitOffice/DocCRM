import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import NotificationBell from '@/components/crm/NotificationBell.vue';
import { apiGet, apiPost } from '@/services/http';

vi.mock('@/services/http', () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
}));

const DrawerStub = {
  props: ['visible', 'header'],
  emits: ['update:visible'],
  template:
    '<section v-if="visible" class="drawer-stub"><header>{{ header }}</header><slot /></section>',
};

const ButtonStub = {
  props: ['disabled', 'loading'],
  template:
    '<button :disabled="disabled" :data-loading="loading ? \'true\' : \'false\'"><slot /></button>',
};

const BadgeStub = {
  props: ['count'],
  template: '<div :data-count="count"><slot /></div>',
};

const EmptyStateStub = {
  props: ['title', 'description'],
  template: '<div class="empty-state"><strong>{{ title }}</strong><p>{{ description }}</p></div>',
};

const ErrorStateStub = {
  props: ['message'],
  emits: ['retry'],
  template:
    '<div class="error-state"><span>{{ message }}</span><button @click="$emit(\'retry\')">重新加载</button></div>',
};

async function mountNotificationBell() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: { template: '<div />' } }],
  });

  return mount(NotificationBell, {
    attachTo: document.body,
    global: {
      plugins: [router],
      stubs: {
        't-drawer': DrawerStub,
        't-button': ButtonStub,
        't-badge': BadgeStub,
        't-space': { template: '<div><slot /></div>' },
        't-pagination': { template: '<div class="pagination-stub" />' },
        EmptyState: EmptyStateStub,
        ErrorState: ErrorStateStub,
      },
    },
  });
}

const notice = {
  id: 'notice-1',
  title: '任务将在 24 小时内到期',
  kind: 'TASK_DUE',
  resourceName: '客户跟进任务',
  resourceCode: 'task',
  resourceId: 'task-1',
  readAt: null,
  createdAt: '2026-11-18T09:00:00.000Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(apiPost).mockImplementation(async () => ({ count: 1 }) as never);
});

describe('notification inbox', () => {
  it('renders the authorized notification returned by the API', async () => {
    vi.mocked(apiGet).mockImplementation(
      async () =>
        ({
          items: [notice],
          unread: 1,
          total: 1,
          page: 1,
          pageSize: 20,
        }) as never,
    );

    const wrapper = await mountNotificationBell();
    await flushPromises();
    await wrapper.find('[aria-label="消息通知"]').trigger('click');
    await flushPromises();

    expect(wrapper.find('.drawer-stub').exists()).toBe(true);
    expect(wrapper.findAll('.notice-item')).toHaveLength(1);
    expect(wrapper.text()).toContain('任务将在 24 小时内到期');
    expect(wrapper.text()).toContain('1 条未读');

    wrapper.unmount();
  });

  it('shows a clear empty state when the API returns no messages', async () => {
    vi.mocked(apiGet).mockImplementation(
      async () =>
        ({
          items: [],
          unread: 0,
          total: 0,
          page: 1,
          pageSize: 20,
        }) as never,
    );

    const wrapper = await mountNotificationBell();
    await flushPromises();
    await wrapper.find('[aria-label="消息通知"]').trigger('click');
    await flushPromises();

    expect(wrapper.find('.empty-state').exists()).toBe(true);
    expect(wrapper.text()).toContain('暂无消息');
    expect(wrapper.find('.error-state').exists()).toBe(false);

    wrapper.unmount();
  });

  it('shows an actionable error instead of breaking the drawer when the payload shape is invalid', async () => {
    vi.mocked(apiGet).mockImplementation(
      async () =>
        ({
          unread: 0,
          total: 0,
        }) as never,
    );

    const wrapper = await mountNotificationBell();
    await flushPromises();
    await wrapper.find('[aria-label="消息通知"]').trigger('click');
    await flushPromises();

    expect(wrapper.find('.drawer-stub').exists()).toBe(true);
    expect(wrapper.find('.error-state').exists()).toBe(true);
    expect(wrapper.text()).toContain('消息列表数据格式异常，请刷新重试');
    expect(wrapper.findAll('.notice-item')).toHaveLength(0);

    wrapper.unmount();
  });

  it('marks every loaded message read across pages without duplicate submissions', async () => {
    const items = Array.from({ length: 20 }, (_, index) => ({
      ...notice,
      id: 'notice-' + index,
      title: '分页未读消息 ' + index,
    }));
    vi.mocked(apiGet).mockImplementation(
      async () =>
        ({
          items,
          unread: 41,
          total: 41,
          page: 1,
          pageSize: 20,
        }) as never,
    );
    let resolveMarkAll!: (value: unknown) => void;
    vi.mocked(apiPost).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveMarkAll = resolve;
        }) as never,
    );

    const wrapper = await mountNotificationBell();
    await flushPromises();
    await wrapper.find('[aria-label="消息通知"]').trigger('click');
    await flushPromises();

    const button = () => wrapper.findAll('button').find((item) => item.text() === '全部标为已读');
    expect(button()?.exists()).toBe(true);
    expect(button()?.attributes('disabled')).toBeUndefined();

    await button()!.trigger('click');
    await button()!.trigger('click');
    await flushPromises();

    expect(apiPost).toHaveBeenCalledTimes(1);
    expect(apiPost).toHaveBeenCalledWith('/notifications/read-all');
    expect(button()?.attributes('data-loading')).toBe('true');

    resolveMarkAll({ count: 41, unread: 0 });
    await flushPromises();

    expect(wrapper.text()).toContain('0 条未读');
    expect(wrapper.find('[data-count="0"]').exists()).toBe(true);
    expect(wrapper.findAll('.notice-item--unread')).toHaveLength(0);
    expect(button()?.attributes('disabled')).toBeDefined();
    expect(button()?.attributes('data-loading')).toBe('false');

    wrapper.unmount();
  });

  it('does not request read-all when there are no unread messages', async () => {
    vi.mocked(apiGet).mockImplementation(
      async () =>
        ({
          items: [{ ...notice, readAt: '2026-11-18T10:00:00.000Z' }],
          unread: 0,
          total: 1,
          page: 1,
          pageSize: 20,
        }) as never,
    );

    const wrapper = await mountNotificationBell();
    await flushPromises();
    await wrapper.find('[aria-label="消息通知"]').trigger('click');
    await flushPromises();

    const button = wrapper.findAll('button').find((item) => item.text() === '全部标为已读');
    expect(button?.attributes('disabled')).toBeDefined();
    await button!.trigger('click');
    await flushPromises();

    expect(apiPost).not.toHaveBeenCalled();

    wrapper.unmount();
  });

  it('keeps unread state and shows a retryable error when read-all fails', async () => {
    vi.mocked(apiGet).mockImplementation(
      async () =>
        ({
          items: [notice],
          unread: 1,
          total: 1,
          page: 1,
          pageSize: 20,
        }) as never,
    );
    vi.mocked(apiPost).mockRejectedValue(new Error('network down'));

    const wrapper = await mountNotificationBell();
    await flushPromises();
    await wrapper.find('[aria-label="消息通知"]').trigger('click');
    await flushPromises();

    const button = wrapper.findAll('button').find((item) => item.text() === '全部标为已读');
    await button!.trigger('click');
    await flushPromises();

    expect(wrapper.text()).toContain('全部标记已读失败，请稍后重试');
    expect(wrapper.text()).toContain('1 条未读');
    expect(wrapper.findAll('.notice-item--unread')).toHaveLength(1);
    expect(wrapper.find('[data-count="1"]').exists()).toBe(true);
    expect(button?.attributes('disabled')).toBeUndefined();
    expect(button?.attributes('data-loading')).toBe('false');

    wrapper.unmount();
  });

  it('accepts a nested data envelope and marks the selected message as read', async () => {
    vi.mocked(apiGet).mockImplementation(
      async () =>
        ({
          data: {
            items: [notice],
            unread: 1,
            total: 1,
          },
        }) as never,
    );

    const wrapper = await mountNotificationBell();
    await flushPromises();
    await wrapper.find('[aria-label="消息通知"]').trigger('click');
    await flushPromises();
    await wrapper.find('.notice-item').trigger('click');
    await flushPromises();

    expect(apiPost).toHaveBeenCalledWith('/notifications/read', { ids: ['notice-1'] });

    wrapper.unmount();
  });
});
