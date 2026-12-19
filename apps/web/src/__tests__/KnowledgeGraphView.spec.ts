import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import TDesign from 'tdesign-vue-next';
import KnowledgeGraphView from '@/views/graph/KnowledgeGraphView.vue';
import { graphApi, type GraphNode, type GraphResult } from '@/services/graph';

const mockAuth = vi.hoisted(() => ({ userId: 'user-a' }));

vi.mock('@/stores/auth', () => ({
  useAuthStore: () => ({ user: { id: mockAuth.userId } }),
}));

vi.mock('@/services/graph', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/graph')>();
  return {
    ...actual,
    graphApi: {
      ...actual.graphApi,
      search: vi.fn(),
      query: vi.fn(),
    },
  };
});

vi.mock('@/components/crm/GraphCanvas.vue', () => ({
  default: {
    props: ['nodes', 'edges', 'path', 'selected', 'search', 'zoom', 'root'],
    emits: ['select', 'expand', 'zoom'],
    template: '<div class="graph-canvas-test" />',
  },
}));

const customerOne: GraphNode = {
  key: 'customer:customer-1',
  id: 'customer-1',
  kind: 'customer',
  label: '测试公司',
  typeLabel: '客户',
  status: null,
};

const customerTwo: GraphNode = {
  key: 'customer:customer-2',
  id: 'customer-2',
  kind: 'customer',
  label: '杭州云杉智造科技有限公司',
  typeLabel: '客户',
  status: null,
};

function graphFor(root: GraphNode): GraphResult {
  const contact: GraphNode = {
    key: `contact:${root.id}-contact`,
    id: `${root.id}-contact`,
    kind: 'contact',
    label: '关联联系人',
    typeLabel: '联系人',
    status: null,
  };
  return {
    root: root.key,
    nodes: [root, contact],
    edges: [{ source: root.key, target: contact.key, type: 'PRIMARY_CONTACT' }],
    path: [],
    truncated: false,
    elapsedMs: 4,
    projectionMayLag: false,
  };
}

async function render() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/graph', component: { template: '<div />' } }],
  });
  await router.push('/graph');
  await router.isReady();

  const wrapper = mount(KnowledgeGraphView, {
    attachTo: document.body,
    global: {
      plugins: [TDesign, router],
      stubs: {
        AppPageHeader: { template: '<div class="page-header-stub" />' },
      },
    },
  });
  await flushPromises();
  return wrapper;
}

beforeEach(() => {
  window.localStorage.clear();
  mockAuth.userId = 'user-a';
  vi.clearAllMocks();
  vi.mocked(graphApi.search).mockResolvedValue({
    items: [customerOne, customerTwo],
    total: 2,
  });
  vi.mocked(graphApi.query).mockImplementation(async (kind, id) => {
    const root = [customerOne, customerTwo].find(
      (node) => node.kind === kind && node.id === id,
    );
    if (!root) throw new Error('节点不存在或无权访问');
    return graphFor(root);
  });
});

describe('business graph selection', () => {
  it('opens the first available customer by default and keeps its highlight after canvas interactions', async () => {
    const wrapper = await render();
    const items = wrapper.findAll('.graph-search-results button');

    expect(graphApi.search).toHaveBeenCalledWith('customer', '', 1);
    expect(graphApi.query).toHaveBeenCalledWith('customer', 'customer-1', 1);
    expect(items[0].classes()).toContain('is-selected');
    expect(items[0].attributes('aria-pressed')).toBe('true');
    expect(wrapper.find('.graph-detail-heading h3').text()).toBe('测试公司');

    await wrapper.find('.graph-stage').trigger('click');
    await wrapper.find('button[title="放大图谱"]').trigger('click');
    await flushPromises();

    expect(wrapper.findAll('.graph-search-results button')[0].classes()).toContain(
      'is-selected',
    );
    wrapper.unmount();
  });

  it('changes the selected node across the list, canvas data and detail panel', async () => {
    const wrapper = await render();
    const items = wrapper.findAll('.graph-search-results button');

    await items[1].trigger('click');
    await flushPromises();

    const updatedItems = wrapper.findAll('.graph-search-results button');
    expect(updatedItems[0].classes()).not.toContain('is-selected');
    expect(updatedItems[1].classes()).toContain('is-selected');
    expect(wrapper.find('.graph-detail-heading h3').text()).toBe(customerTwo.label);
    expect(window.localStorage.getItem('doccrm:business-graph:selected:user-a')).toContain(
      'customer-2',
    );
    wrapper.unmount();
  });

  it('restores the last selected node for the same user but does not reuse it for another account', async () => {
    window.localStorage.setItem(
      'doccrm:business-graph:selected:user-a',
      JSON.stringify({ key: customerTwo.key, kind: customerTwo.kind, id: customerTwo.id }),
    );

    const sameUser = await render();
    expect(graphApi.query).toHaveBeenCalledWith('customer', 'customer-2', 1);
    expect(sameUser.findAll('.graph-search-results button')[1].classes()).toContain(
      'is-selected',
    );
    sameUser.unmount();

    vi.mocked(graphApi.query).mockClear();
    mockAuth.userId = 'user-b';
    const otherUser = await render();

    expect(graphApi.query).toHaveBeenCalledWith('customer', 'customer-1', 1);
    expect(graphApi.query).not.toHaveBeenCalledWith('customer', 'customer-2', 1);
    expect(otherUser.findAll('.graph-search-results button')[0].classes()).toContain(
      'is-selected',
    );
    otherUser.unmount();
  });

  it('falls back to the first available node when the saved node is no longer accessible', async () => {
    window.localStorage.setItem(
      'doccrm:business-graph:selected:user-a',
      JSON.stringify({ key: 'customer:removed', kind: 'customer', id: 'removed' }),
    );

    const wrapper = await render();

    expect(graphApi.query).toHaveBeenNthCalledWith(1, 'customer', 'removed', 1);
    expect(graphApi.query).toHaveBeenNthCalledWith(2, 'customer', 'customer-1', 1);
    expect(wrapper.findAll('.graph-search-results button')[0].classes()).toContain(
      'is-selected',
    );
    wrapper.unmount();
  });

  it('keeps pagination controls on one row and hides the total count', async () => {
    vi.mocked(graphApi.search).mockResolvedValue({
      items: [customerOne, customerTwo],
      total: 60,
    });

    const wrapper = await render();
    const pagination = wrapper.find('.graph-search-pagination');

    expect(pagination.exists()).toBe(true);
    expect(pagination.find('.t-pagination__btn-prev').exists()).toBe(true);
    expect(pagination.find('.t-pagination__pager').exists()).toBe(true);
    expect(pagination.find('.t-pagination__btn-next').exists()).toBe(true);
    expect(pagination.find('.t-pagination__total').exists()).toBe(false);
    wrapper.unmount();
  });

  it('clears the selection only when the available node result is empty', async () => {
    vi.mocked(graphApi.search).mockResolvedValue({ items: [], total: 0 });
    window.localStorage.setItem(
      'doccrm:business-graph:selected:user-a',
      JSON.stringify({ key: customerOne.key, kind: customerOne.kind, id: customerOne.id }),
    );

    const wrapper = await render();

    expect(graphApi.query).not.toHaveBeenCalled();
    expect(wrapper.find('.graph-empty').exists()).toBe(true);
    expect(window.localStorage.getItem('doccrm:business-graph:selected:user-a')).toBeNull();
    wrapper.unmount();
  });
});
