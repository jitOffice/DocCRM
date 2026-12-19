import { describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import TDesign from 'tdesign-vue-next';
import NotificationBell from '@/components/crm/NotificationBell.vue';
import { apiGet, apiPost } from '@/services/http';

vi.mock('@/services/http', () => ({ apiGet: vi.fn(), apiPost: vi.fn() }));

describe('notification drawer with real TDesign component', () => {
  it('renders message body inside the actual TDrawer default slot', async () => {
    vi.mocked(apiGet).mockResolvedValue({
      items: [{
        id: '00000000-0000-4000-8000-000000000001',
        title: '抽屉真实渲染测试消息',
        kind: 'TASK_DUE',
        resourceName: '测试任务',
        resourceCode: 'task',
        resourceId: '00000000-0000-4000-8000-000000000002',
        readAt: null,
        createdAt: '2026-11-18T09:00:00.000Z',
      }],
      unread: 1,
      total: 1,
      page: 1,
      pageSize: 20,
    } as never);
    vi.mocked(apiPost).mockResolvedValue({ count: 1 } as never);
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:pathMatch(.*)*', component: { template: '<div />' } }],
    });
    const wrapper = mount(NotificationBell, {
      attachTo: document.body,
      global: { plugins: [router, TDesign] },
    });
    await flushPromises();
    await wrapper.find('button[aria-label="消息通知"]').trigger('click');
    await new Promise((resolve) => setTimeout(resolve, 80));
    await flushPromises();
    const drawer = document.body.querySelector('.t-drawer--open');
    expect(drawer).toBeTruthy();
    expect(drawer?.parentElement).toBe(document.body);
    expect(document.body.querySelector('.notice-panel')).toBeTruthy();
    expect(document.body.querySelectorAll('.notice-item')).toHaveLength(1);
    expect(document.body.textContent).toContain('抽屉真实渲染测试消息');
    wrapper.unmount();
  });
});
