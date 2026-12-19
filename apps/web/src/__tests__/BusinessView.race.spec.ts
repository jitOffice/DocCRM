import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reactive, nextTick } from 'vue';
import { shallowMount, flushPromises } from '@vue/test-utils';
import type { CrmRecord, CrmResource } from '@doccrm/shared';
import BusinessView from '@/views/crm/BusinessView.vue';
import DocumentBindingsPanel from '@/components/crm/DocumentBindingsPanel.vue';
import DetailDrawer from '@/components/crm/DetailDrawer.vue';
import { crmApi } from '@/services/crm';

const route = reactive({ query: {} as Record<string, string> });
vi.mock('vue-router', () => ({ useRoute: () => route, useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/stores/auth', () => ({
  useAuthStore: () => ({ hasPermission: () => false, user: { id: 'user' } }),
}));
vi.mock('@/services/crm', () => ({
  crmApi: { list: vi.fn(), get: vi.fn(), history: vi.fn(), sources: vi.fn() },
}));
const ids = {
  lead: '4b7cb846-fd3a-4381-9448-88094bbe7e0d',
  customer: '4eab6b41-6c50-46ac-83e3-d6c79facd55c',
  opportunity: '11111111-1111-4111-8111-111111111111',
};
const record = (kind: keyof typeof ids) =>
  ({ id: ids[kind], name: kind, updatedAt: '2026-11-20T09:00:00Z' }) as CrmRecord;
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (cause: unknown) => void;
  const promise = new Promise<T>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}
let wrappers: ReturnType<typeof shallowMount>[] = [];
function render(resource: CrmResource = 'lead') {
  const w = shallowMount(BusinessView, {
    props: { resource },
    global: {
      renderStubDefaultSlot: true,
      stubs: {
        DataTable: {
          name: 'DataTable',
          props: ['data'],
          template: '<div><slot v-for="row in data" name="name" :row="row" /></div>',
        },
      },
    },
  });
  wrappers.push(w);
  return w;
}
async function open(w: ReturnType<typeof render>) {
  await flushPromises();
  await w.get('.crm-record-link').trigger('click');
  await flushPromises();
}
beforeEach(() => {
  vi.resetAllMocks();
  route.query = {};
  vi.mocked(crmApi.list).mockImplementation(
    async (kind) => ({ items: [record(kind as keyof typeof ids)], total: 1 }) as never,
  );
  vi.mocked(crmApi.get).mockImplementation(async (kind) => record(kind as keyof typeof ids));
  vi.mocked(crmApi.sources).mockResolvedValue({} as never);
  vi.mocked(crmApi.history).mockResolvedValue({ items: [] } as never);
});
afterEach(() => {
  wrappers.forEach((w) => w.unmount());
  wrappers = [];
});
describe('business detail navigation ownership', () => {
  it.each([
    ['lead', 'customer'],
    ['customer', 'opportunity'],
  ] as const)('unmounts %s documents when changing to %s', async (from, to) => {
    const w = render(from);
    await open(w);
    expect(w.getComponent(DocumentBindingsPanel).props()).toMatchObject({
      businessType: from,
      businessId: ids[from],
    });
    await w.setProps({ resource: to });
    expect(w.findComponent(DocumentBindingsPanel).exists()).toBe(false);
    expect(w.getComponent(DetailDrawer).props('visible')).toBe(false);
    await open(w);
    expect(w.getComponent(DocumentBindingsPanel).props()).toMatchObject({
      businessType: to,
      businessId: ids[to],
    });
  });
  it('ignores slow list and detail responses during rapid lead/customer/opportunity switching', async () => {
    const slow = deferred<CrmRecord>();
    vi.mocked(crmApi.get).mockReturnValueOnce(slow.promise);
    const w = render();
    await open(w);
    const list = deferred<Awaited<ReturnType<typeof crmApi.list>>>();
    vi.mocked(crmApi.list).mockReturnValueOnce(list.promise);
    await w.setProps({ resource: 'customer' });
    await w.setProps({ resource: 'opportunity' });
    await open(w);
    slow.resolve(record('lead'));
    list.resolve({ items: [record('customer')], total: 1 } as never);
    await flushPromises();
    expect(w.getComponent(DocumentBindingsPanel).props()).toMatchObject({
      businessType: 'opportunity',
      businessId: ids.opportunity,
    });
    expect(w.getComponent({ name: 'DataTable' }).props('data')).toEqual([record('opportunity')]);
  });
  it('guards the route detail fetch before showDetail and waits for the current list', async () => {
    const old = deferred<CrmRecord>();
    route.query = { recordId: ids.lead };
    vi.mocked(crmApi.get).mockReturnValueOnce(old.promise);
    const w = render();
    await flushPromises();
    const list = deferred<Awaited<ReturnType<typeof crmApi.list>>>();
    vi.mocked(crmApi.list).mockReturnValueOnce(list.promise);
    route.query = { recordId: ids.customer };
    await w.setProps({ resource: 'customer' });
    expect(vi.mocked(crmApi.get).mock.calls.some((c) => c[0] === 'customer')).toBe(false);
    list.resolve({ items: [record('customer')], total: 1 } as never);
    await flushPromises();
    old.resolve(record('lead'));
    await flushPromises();
    expect(w.getComponent(DocumentBindingsPanel).props()).toMatchObject({
      businessType: 'customer',
      businessId: ids.customer,
    });
  });
  it('closing a drawer invalidates an in-flight detail and removes its document panel', async () => {
    const slow = deferred<CrmRecord>();
    vi.mocked(crmApi.get).mockReturnValueOnce(slow.promise);
    const w = render();
    await open(w);
    w.getComponent(DetailDrawer).vm.$emit('update:visible', false);
    await nextTick();
    expect(w.findComponent(DocumentBindingsPanel).exists()).toBe(false);
    slow.resolve(record('lead'));
    await flushPromises();
    expect(w.getComponent(DetailDrawer).props('visible')).toBe(false);
    expect(w.findComponent(DocumentBindingsPanel).exists()).toBe(false);
  });
  it('changing recordId on the same resource clears the previous record immediately', async () => {
    const w = render('customer');
    await open(w);
    route.query = { recordId: '22222222-2222-4222-8222-222222222222' };
    await nextTick();
    expect(w.findComponent(DocumentBindingsPanel).exists()).toBe(false);
  });
});
