import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import { flushPromises, shallowMount } from '@vue/test-utils';
import type { CrmRecord, CrmResource } from '@doccrm/shared';
import BusinessView from '@/views/crm/BusinessView.vue';
import { crmApi } from '@/services/crm';

const route = reactive({ query: {} as Record<string, string> });
const authState = {
  permissions: [] as string[],
  user: { id: 'user-1', displayName: '当前用户' },
};

vi.mock('vue-router', () => ({ useRoute: () => route, useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/stores/auth', () => ({
  useAuthStore: () => ({
    hasPermission: (code: string) => authState.permissions.includes(code),
    user: authState.user,
  }),
}));
vi.mock('@/services/crm', () => ({
  crmApi: {
    list: vi.fn(),
    get: vi.fn(),
    history: vi.fn(),
    sources: vi.fn(),
    board: vi.fn(),
    owners: vi.fn(),
    previewOwner: vi.fn(),
    save: vi.fn(),
  },
}));

const lead = {
  id: '11111111-1111-4111-8111-111111111111',
  name: '负责人展示线索',
  ownerId: 'owner-2',
  ownerName: '苏雨晴',
  status: 'NEW',
  updatedAt: '2026-11-20T09:00:00Z',
} as CrmRecord & { ownerName: string };

let wrappers: ReturnType<typeof shallowMount>[] = [];
function render(resource: CrmResource = 'lead') {
  const wrapper = shallowMount(BusinessView, {
    props: { resource },
    global: {
      renderStubDefaultSlot: true,
      stubs: {
        DataTable: {
          name: 'DataTable',
          props: ['data', 'columns'],
          template: '<div><slot v-for="row in data" name="name" :row="row" /></div>',
        },
      },
    },
  });
  wrappers.push(wrapper);
  return wrapper;
}

beforeEach(() => {
  vi.resetAllMocks();
  route.query = {};
  authState.permissions = [];
  vi.mocked(crmApi.list).mockResolvedValue({ items: [lead], total: 1 } as never);
  vi.mocked(crmApi.get).mockResolvedValue(lead as never);
  vi.mocked(crmApi.sources).mockResolvedValue({} as never);
  vi.mocked(crmApi.history).mockResolvedValue({ items: [] } as never);
  vi.mocked(crmApi.board).mockResolvedValue({ columns: [] } as never);
});

afterEach(() => {
  wrappers.forEach((wrapper) => wrapper.unmount());
  wrappers = [];
});

describe('CRM owner presentation and views', () => {
  it('renders the real owner name in the list column and record detail', async () => {
    const wrapper = render('lead');
    await flushPromises();
    const table = wrapper.getComponent({ name: 'DataTable' });
    expect(table.props('columns')).toEqual(
      expect.arrayContaining([expect.objectContaining({ colKey: 'ownerName', title: '负责人' })]),
    );
    expect(table.props('data')[0].ownerName).toBe('苏雨晴');
    await wrapper.get('.crm-record-link').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('负责人');
    expect(wrapper.text()).toContain('苏雨晴');
  });

  it('keeps the owner field read-only without the assign permission', async () => {
    const wrapper = render('lead');
    await flushPromises();
    const setup = (wrapper.vm as unknown as { $: { setupState: Record<string, unknown> } }).$
      .setupState;
    expect(setup.canAssignOwner).toBe(false);
  });

  it('enables owner assignment when the account holds the assign permission', async () => {
    authState.permissions = ['crm:lead:assign'];
    const wrapper = render('lead');
    await flushPromises();
    const setup = (wrapper.vm as unknown as { $: { setupState: Record<string, unknown> } }).$
      .setupState;
    expect(setup.canAssignOwner).toBe(true);
  });

  it('filters opportunities by the current owner in both list and board modes', async () => {
    const wrapper = render('opportunity');
    await flushPromises();
    const setup = (
      wrapper.vm as unknown as {
        $: { setupState: Record<string, unknown> };
      }
    ).$.setupState;
    const setView = setup.setOpportunityView as (value: 'visible' | 'mine') => void;
    setView('mine');
    await flushPromises();
    const listCall = vi.mocked(crmApi.list).mock.calls.at(-1)!;
    expect(listCall[1]).toMatchObject({ ownerId: 'user-1' });

    const setMode = setup.setMode as (value: 'list' | 'board') => void;
    setMode('board');
    await flushPromises();
    const boardCall = vi.mocked(crmApi.board).mock.calls.at(-1)!;
    expect(boardCall[0]).toMatchObject({ ownerId: 'user-1' });
  });
});
