import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import UsersView from '@/views/admin/UsersView.vue';
import { useAuthStore } from '@/stores/auth';
const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  get: vi.fn(),
  approveRegistration: vi.fn(),
  rejectRegistration: vi.fn(),
  registrationHistory: vi.fn(),
  update: vi.fn(),
  setRoles: vi.fn(),
  confirm: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
}));
vi.mock('@/services/admin', () => ({
  adminUsersApi: mocks,
  adminDepartmentsApi: {
    flat: async () => [{ id: 'dept', name: '销售部', status: 'ACTIVE', type: 'DEPARTMENT' }],
  },
  adminRolesApi: {
    list: async () => ({
      items: [
        { id: 'role', code: 'SALES', name: '销售', status: 'ACTIVE' },
        { id: 'admin', code: 'SYS_ADMIN', name: '系统管理员', status: 'ACTIVE' },
        { id: 'off', code: 'OFF', name: '停用', status: 'DISABLED' },
      ],
    }),
  },
}));
vi.mock('tdesign-vue-next', () => ({
  MessagePlugin: { success: mocks.success, error: mocks.error, warning: mocks.warning },
  DialogPlugin: { confirm: mocks.confirm },
}));
const pending = {
  id: 'user',
  username: 'applicant',
  displayName: '申请人',
  email: 'applicant@example.com',
  createdAt: '2026-11-20T00:00:00Z',
  status: 'PENDING',
  primaryDepartmentId: null,
  primaryDepartment: null,
  roles: [],
  teams: [],
  registrationSubmittedAt: '2026-11-20T00:00:00Z',
  registrationAttempt: 1,
};
const stubs: Record<string, any> = {};
for (const name of ['t-card', 't-space', 't-form', 't-form-item', 't-tag', 't-loading'])
  stubs[name] = { template: '<div><slot/></div>' };
for (const name of ['t-button', 't-link'])
  stubs[name] = { template: '<button @click="$emit(\'click\')"><slot/></button>' };
stubs.AppPageHeader = { template: '<div><slot name="actions"/></div>' };
stubs['t-dialog'] = {
  props: ['visible', 'header'],
  template:
    '<div v-if="visible" role="dialog"><h2>{{header}}</h2><slot/><button @click="$emit(\'confirm\')">确认</button></div>',
};
stubs['t-table'] = {
  props: ['data'],
  template:
    '<div><div v-for="row in data" :key="row.id"><span>{{row.email}}</span><slot name="primaryDepartment" :row="row"/><slot name="teams" :row="row"/><slot name="status" :row="row"/><slot name="createdAt" :row="row"/><slot name="operations" :row="row"/></div></div>',
};
for (const name of ['t-input', 't-select', 't-pagination']) stubs[name] = true;
stubs['t-textarea'] = { template: '<textarea/>' };
function setup(role = 'SYS_ADMIN') {
  const auth = useAuthStore();
  auth.profile = {
    roles: [{ code: role }],
    permissions: [
      'system:user:read',
      'system:user:update',
      'system:user:disable',
      'system:role:assign',
      'system:department:read',
      'system:role:read',
    ],
  } as any;
  const wrapper = mount(UsersView, { global: { stubs } });
  const state = (wrapper.vm as any).$.setupState;
  return { wrapper, state };
}
beforeEach(() => {
  setActivePinia(createPinia());
  vi.clearAllMocks();
  mocks.list.mockImplementation(async (params) => ({
    items: params.pageSize === 1 ? [] : [pending],
    total: 3,
    page: 1,
    pageSize: params.pageSize,
  }));
  mocks.get.mockResolvedValue(pending);
  mocks.approveRegistration.mockResolvedValue({ ...pending, status: 'ACTIVE' });
  mocks.rejectRegistration.mockResolvedValue({ ...pending, status: 'REJECTED' });
  mocks.registrationHistory.mockResolvedValue([
    {
      id: 'log-1',
      action: 'SUBMITTED',
      attempt: 1,
      result: 'SUCCESS',
      reason: null,
      summary: '提交注册申请',
      reviewer: null,
      createdAt: '2026-11-20T00:00:00Z',
    },
  ]);
  mocks.confirm.mockReturnValue({ destroy: vi.fn() });
});
describe('registration review in user management', () => {
  it('shows SYS_ADMIN review card, pending count, operations and registration time', async () => {
    const { wrapper } = setup();
    await flushPromises();
    expect(wrapper.text()).toContain('注册账号审核');
    expect(wrapper.text()).toContain('3 条待审核');
    expect(wrapper.text()).toContain('审核申请');
    expect(wrapper.text()).toContain('拒绝');
    expect(wrapper.text()).toContain('2026');
  });
  it('hides review even when an ordinary role has all user-management permissions', async () => {
    const { wrapper } = setup('SALES');
    await flushPromises();
    expect(wrapper.text()).not.toContain('注册账号审核');
    expect(wrapper.text()).not.toContain('审核申请');
    expect(wrapper.text()).not.toContain('拒绝');
  });
  it('defaults to all users and explicitly counts PENDING', async () => {
    setup();
    await flushPromises();
    expect(mocks.list).toHaveBeenCalledWith(expect.objectContaining({ status: undefined }));
    expect(mocks.list).toHaveBeenCalledWith({ page: 1, pageSize: 1, status: 'PENDING' });
  });
  it('includes subordinate teams when filtering by an organization', async () => {
    const { state } = setup();
    await flushPromises();
    state.filters.departmentId = 'dept';
    await state.load();
    expect(mocks.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ departmentId: 'dept', includeDescendants: true }),
    );
  });
  it('renders the resolved primary department and member teams returned by the API', async () => {
    mocks.list.mockImplementation(async (params) => ({
      items:
        params.pageSize === 1
          ? []
          : [
              {
                ...pending,
                status: 'ACTIVE',
                primaryDepartmentId: 'team',
                primaryDepartment: {
                  id: 'dept',
                  name: '企业客户事业部',
                  code: 'DEPT',
                  type: 'DEPARTMENT',
                  parentId: 'company',
                  status: 'ACTIVE',
                },
                teams: [
                  {
                    id: 'team',
                    name: '华东销售部',
                    code: 'TEAM',
                    type: 'TEAM',
                    parentId: 'dept',
                    status: 'ACTIVE',
                  },
                ],
              },
            ],
      total: 1,
      page: params.page,
      pageSize: params.pageSize,
    }));
    const { wrapper } = setup();
    await flushPromises();
    expect(wrapper.text()).toContain('企业客户事业部');
    expect(wrapper.text()).toContain('华东销售部');
  });
  it('pending shortcut clears stale search, role and department filters', async () => {
    const { state } = setup();
    await flushPromises();
    Object.assign(state.filters, { q: 'old', departmentId: 'old', roleId: 'old' });
    state.pagination.page = 5;
    state.showPendingRegistrations();
    await flushPromises();
    expect(mocks.list).toHaveBeenLastCalledWith(
      expect.objectContaining({
        page: 1,
        status: 'PENDING',
        q: undefined,
        departmentId: undefined,
        roleId: undefined,
      }),
    );
  });
  it('opens applicant details and excludes SYS_ADMIN from available roles', async () => {
    const { wrapper, state } = setup();
    await flushPromises();
    await state.openRegistrationReview(pending);
    expect(wrapper.text()).toContain('applicant@example.com');
    expect(wrapper.text()).toContain('账号：applicant');
    expect(state.registrationRoleOptions.map((r: any) => r.value)).not.toContain('admin');
    expect(state.registrationRoleOptions.find((r: any) => r.value === 'off').disabled).toBe(true);
  });
  it('shows the full application and review history while reviewing a resubmission', async () => {
    mocks.registrationHistory.mockResolvedValueOnce([
      {
        id: 'log-1',
        action: 'SUBMITTED',
        attempt: 1,
        result: 'SUCCESS',
        reason: null,
        summary: '提交注册申请',
        reviewer: null,
        createdAt: '2026-11-18T00:00:00Z',
      },
      {
        id: 'log-2',
        action: 'REJECTED',
        attempt: 1,
        result: 'SUCCESS',
        reason: '资料不完整',
        summary: '拒绝注册申请',
        reviewer: { id: 'admin', displayName: '审核管理员', email: 'admin@example.com' },
        createdAt: '2026-11-19T00:00:00Z',
      },
      {
        id: 'log-3',
        action: 'RESUBMITTED',
        attempt: 2,
        result: 'SUCCESS',
        reason: null,
        summary: '重新提交注册申请',
        reviewer: null,
        createdAt: '2026-11-20T00:00:00Z',
      },
    ]);
    const { wrapper, state } = setup();
    await flushPromises();
    await state.openRegistrationReview({ ...pending, registrationAttempt: 2 });
    await flushPromises();

    expect(wrapper.text()).toContain('申请与审核记录');
    expect(wrapper.text()).toContain('重新提交注册申请');
    expect(wrapper.text()).toContain('拒绝原因：资料不完整');
    expect(wrapper.text()).toContain('审核人：审核管理员');
  });

  it.each(['department', 'roles'])('does not submit without %s', async (missing) => {
    const { state } = setup();
    await flushPromises();
    await state.openRegistrationReview(pending);
    Object.assign(state.registrationReviewForm, {
      primaryDepartmentId: missing === 'department' ? '' : 'dept',
      roleIds: missing === 'roles' ? [] : ['role'],
    });
    await state.submitRegistrationReview();
    expect(mocks.approveRegistration).not.toHaveBeenCalled();
    expect(mocks.warning).toHaveBeenCalled();
  });
  it('submits one atomic request and refreshes list and count', async () => {
    const { state } = setup();
    await flushPromises();
    await state.openRegistrationReview(pending);
    Object.assign(state.registrationReviewForm, { primaryDepartmentId: 'dept', roleIds: ['role'] });
    const before = mocks.list.mock.calls.length;
    await state.submitRegistrationReview();
    expect(mocks.approveRegistration).toHaveBeenCalledWith('user', {
      primaryDepartmentId: 'dept',
      roleIds: ['role'],
    });
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.setRoles).not.toHaveBeenCalled();
    expect(mocks.list.mock.calls.length).toBe(before + 2);
    expect(state.registrationReviewVisible).toBe(false);
    expect(mocks.success).toHaveBeenCalled();
  });
  it('requires rejection confirmation and records the reason', async () => {
    const { state } = setup();
    await flushPromises();
    state.rejectRegistration(pending);
    expect(mocks.rejectRegistration).not.toHaveBeenCalled();
    expect(state.rejectDialogVisible).toBe(true);
    state.rejectReason = '资料不完整';
    const before = mocks.list.mock.calls.length;
    await state.confirmRejectRegistration();
    expect(mocks.rejectRegistration).toHaveBeenCalledWith('user', { reason: '资料不完整' });
    expect(mocks.list.mock.calls.length).toBe(before + 2);
  });
  it('keeps review open with a readable API error and permits retry', async () => {
    const { state } = setup();
    await flushPromises();
    await state.openRegistrationReview(pending);
    Object.assign(state.registrationReviewForm, { primaryDepartmentId: 'dept', roleIds: ['role'] });
    mocks.approveRegistration.mockRejectedValueOnce(new Error('主部门已停用，请重新选择'));
    await state.submitRegistrationReview();
    expect(mocks.error).toHaveBeenCalledWith('主部门已停用，请重新选择');
    expect(state.registrationReviewVisible).toBe(true);
    expect(state.registrationReviewSubmitting).toBe(false);
    await state.submitRegistrationReview();
    expect(state.registrationReviewVisible).toBe(false);
  });
  it('shows rejection API errors and releases the submitting state', async () => {
    const { state } = setup();
    await flushPromises();
    mocks.rejectRegistration.mockRejectedValueOnce(new Error('申请已处理，请刷新'));
    state.rejectRegistration(pending);
    await state.confirmRejectRegistration();
    expect(mocks.error).toHaveBeenCalledWith('申请已处理，请刷新');
    expect(state.rejectSubmitting).toBe(false);
  });
  it('reloads server status/count after remount and does not offer enable for rejected users', async () => {
    const first = setup();
    await flushPromises();
    first.wrapper.unmount();
    mocks.list.mockImplementation(async () => ({
      items: [{ ...pending, status: 'REJECTED' }],
      total: 0,
    }));
    const { wrapper } = setup();
    await flushPromises();
    expect(wrapper.text()).toContain('已拒绝');
    expect(wrapper.text()).toContain('0 条待审核');
    expect(wrapper.findAll('button').some((button) => button.text() === '审核申请')).toBe(false);
    expect(wrapper.findAll('button').some((button) => button.text() === '启用')).toBe(false);
  });
});
