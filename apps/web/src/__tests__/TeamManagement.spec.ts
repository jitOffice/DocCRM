import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import DepartmentsView from '@/views/admin/DepartmentsView.vue';
import { useAuthStore } from '@/stores/auth';
enableAutoUnmount(afterEach);
const mocks = vi.hoisted(() => ({
  tree: vi.fn(),
  list: vi.fn(),
  remove: vi.fn(),
  invite: vi.fn(),
  confirm: vi.fn(),
  invitationList: vi.fn(),
}));
vi.mock('@/services/admin', () => ({
  adminDepartmentsApi: { tree: mocks.tree },
  adminUsersApi: { list: mocks.list, remove: mocks.remove },
  adminRolesApi: { list: async () => ({ items: [], totalPages: 1 }) },
  adminInvitationsApi: { create: mocks.invite, list: mocks.invitationList },
}));
vi.mock('tdesign-vue-next', () => ({
  MessagePlugin: { success: vi.fn(), warning: vi.fn() },
  DialogPlugin: { confirm: mocks.confirm },
}));
const member = {
  id: 'member',
  username: 'member',
  displayName: '张三',
  email: 'zhang@example.com',
  status: 'ACTIVE',
  primaryDepartment: { name: '研发部' },
  roles: [{ id: 'role', name: '销售人员' }],
  teams: [],
  lastLoginAt: null,
};
const tree = [
  {
    id: 'company',
    name: '企业',
    code: 'CORP',
    type: 'COMPANY',
    status: 'ACTIVE',
    memberCount: 1,
    children: [
      {
        id: 'dept',
        name: '研发部',
        type: 'DEPARTMENT',
        status: 'ACTIVE',
        memberCount: 1,
        children: [],
      },
    ],
  },
];
const stubs: Record<string, any> = {
  TeamMemberDialog: true,
  AppPageHeader: { props: ['title'], template: '<header>{{title}}<slot name="actions"/></header>' },
};
for (const name of ['t-button', 't-link'])
  stubs[name] = { template: `<button @click="$emit('click')"><slot/></button>` };
for (const name of ['t-tag', 't-form', 't-form-item'])
  stubs[name] = { template: '<div><slot/></div>' };
for (const name of [
  't-dialog',
  't-input',
  't-select',
  't-pagination',
  't-dropdown',
  't-dropdown-menu',
  't-dropdown-item',
  't-input-number',
  't-textarea',
  't-alert',
  't-space',
  't-table',
])
  stubs[name] = true;
function setup(
  permissions = [
    'system:user:read',
    'system:user:create',
    'system:user:update',
    'system:user:disable',
    'system:role:assign',
  ],
) {
  const auth = useAuthStore();
  auth.profile = { roles: [{ code: 'SYS_ADMIN' }], permissions } as any;
  const wrapper = mount(DepartmentsView, { global: { stubs } });
  return { wrapper, state: (wrapper.vm as any).$.setupState };
}
beforeEach(() => {
  setActivePinia(createPinia());
  vi.clearAllMocks();
  mocks.tree.mockResolvedValue(tree);
  mocks.list.mockResolvedValue({ items: [member], total: 1, totalPages: 1 });
  mocks.invitationList.mockResolvedValue([]);
  mocks.confirm.mockReturnValue({ destroy: vi.fn() });
});
describe('team management behavior', () => {
  it('renders actual names, departments, friendly roles and honest unavailable fields', async () => {
    const { wrapper } = setup();
    await flushPromises();
    expect(wrapper.text()).toContain('团队管理');
    expect(wrapper.text()).toContain(member.email);
    expect(wrapper.text()).toContain('销售人员');
    expect(wrapper.text()).toContain('未配置');
    expect(wrapper.text()).toContain('尚未登录');
    expect(wrapper.text()).not.toContain('在线');
  });
  it('selects organizations and combines descendant, name and role filters', async () => {
    const { state } = setup();
    await flushPromises();
    state.filter.q = 'zhang@example.com';
    state.filter.roleId = 'role';
    state.chooseDepartment('dept');
    await flushPromises();
    expect(mocks.list).toHaveBeenLastCalledWith(
      expect.objectContaining({
        departmentId: 'dept',
        includeDescendants: true,
        q: 'zhang@example.com',
        roleId: 'role',
      }),
    );
  });
  it('expands and collapses organization nodes without losing selection', async () => {
    const { state } = setup();
    await flushPromises();
    state.toggleNode('company');
    expect(state.visibleRows).toHaveLength(1);
    state.toggleNode('company');
    expect(state.visibleRows).toHaveLength(2);
    expect(state.selectedId).toBe('company');
  });
  it('supports per-page selection and clears it on organization changes', async () => {
    const { state } = setup();
    await flushPromises();
    state.selectAll();
    expect(state.selection).toEqual(['member']);
    state.chooseDepartment('dept');
    expect(state.selection).toEqual([]);
  });
  it('discards late requests from a previously selected organization', async () => {
    const { state } = setup();
    await flushPromises();
    let complete: any;
    mocks.list.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    state.chooseDepartment('dept');
    mocks.list.mockResolvedValueOnce({ items: [], total: 0 });
    state.chooseDepartment('company');
    await flushPromises();
    complete({ items: [member], total: 1 });
    await flushPromises();
    expect(state.memberRows).toEqual([]);
    expect(state.page.total).toBe(0);
  });
  it('requires confirmation before invoking real member deletion and refreshes on success', async () => {
    const { state } = setup();
    await flushPromises();
    state.deleteMember(member);
    expect(mocks.remove).not.toHaveBeenCalled();
    await mocks.confirm.mock.calls[0][0].onConfirm();
    expect(mocks.remove).toHaveBeenCalledWith(member.id);
    expect(mocks.tree).toHaveBeenCalledTimes(2);
  });
  it('hides privileged actions and does not request unauthorized member data', async () => {
    const { wrapper } = setup([]);
    await flushPromises();
    expect(mocks.list).not.toHaveBeenCalled();
    expect(wrapper.text()).not.toContain('添加成员');
    expect(wrapper.text()).not.toContain('邀请链接');
  });
  it('keeps the team page header free of invitation and member-creation actions', async () => {
    const { wrapper } = setup();
    await flushPromises();
    const header = wrapper.find('header');
    expect(header.text()).not.toContain('添加成员');
    expect(header.text()).not.toContain('邀请链接');
    expect(header.findAll('button')).toHaveLength(0);
  });
  it('creates invitations using selected department, roles and lifetime', async () => {
    const { state } = setup();
    await flushPromises();
    state.inviteForm.departmentId = 'dept';
    state.inviteForm.roleIds = ['role'];
    mocks.invite.mockResolvedValue({
      id: 'invite',
      token: 'inv_valid',
      expiresAt: '2026-12-01T00:00:00Z',
    });
    await state.createInvite();
    expect(mocks.invite).toHaveBeenCalledWith({
      departmentId: 'dept',
      roleIds: ['role'],
      expiresInHours: 72,
    });
    expect(state.inviteLink).toContain('/register#invite=inv_valid');
  });
});
