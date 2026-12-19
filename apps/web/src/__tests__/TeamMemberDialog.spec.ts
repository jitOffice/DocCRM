import { beforeEach, expect, it, vi } from 'vitest';
import { flushPromises, shallowMount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { h } from 'vue';
import TeamMemberDialog from '@/components/admin/TeamMemberDialog.vue';
import { useAuthStore } from '@/stores/auth';
const mocks = vi.hoisted(() => ({ get: vi.fn(), create: vi.fn(), setRoles: vi.fn() }));
vi.mock('@/services/admin', () => ({ adminUsersApi: mocks }));
vi.mock('tdesign-vue-next', () => ({ MessagePlugin: { success: vi.fn() } }));
const member = { id: 'member', roles: [], username: 'member', displayName: '成员' } as any;
const stubs = {
  't-dialog': { template: '<div><slot/></div>' },
  't-loading': { template: '<div><slot/></div>' },
  't-form': {
    setup(_props: unknown, { expose, slots }: any) {
      expose({ validate: async () => true, clearValidate: () => {} });
      return () => h('div', slots.default?.());
    },
  },
  't-form-item': { template: '<div><slot/></div>' },
};
beforeEach(() => {
  setActivePinia(createPinia());
  vi.clearAllMocks();
  useAuthStore().profile = {
    permissions: ['system:role:assign'],
    roles: [{ code: 'SYS_ADMIN' }],
  } as any;
});
it('cancels a detail request without leaving the next add-member dialog loading', async () => {
  let complete: any;
  mocks.get.mockImplementation(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  );
  const wrapper = shallowMount(TeamMemberDialog, {
    props: { visible: false, member, departmentId: 'dept', departments: [], roles: [] },
    global: { stubs },
  });
  await wrapper.setProps({ visible: true });
  expect((wrapper.vm as any).$.setupState.loading).toBe(true);
  await wrapper.setProps({ visible: false });
  await wrapper.setProps({ visible: true, member: null });
  expect((wrapper.vm as any).$.setupState.loading).toBe(false);
  complete(member);
  await flushPromises();
  expect((wrapper.vm as any).$.setupState.detail).toBeNull();
});
it('creates a member with roles and status in one atomic API request', async () => {
  const wrapper = shallowMount(TeamMemberDialog, {
    props: { visible: false, member: null, departmentId: 'dept', departments: [], roles: [] },
    global: { stubs },
  });
  await wrapper.setProps({ visible: true });
  const state = (wrapper.vm as any).$.setupState;
  Object.assign(state.form, {
    username: 'member',
    displayName: '成员',
    email: 'm@example.com',
    password: 'Strong-Member-Password-123',
    roleIds: ['role'],
  });
  await state.save();
  expect(mocks.create).toHaveBeenCalledWith(
    expect.objectContaining({ primaryDepartmentId: 'dept', roleIds: ['role'], status: 'ACTIVE' }),
  );
  expect(mocks.setRoles).not.toHaveBeenCalled();
  expect(wrapper.emitted('changed')).toHaveLength(1);
});
