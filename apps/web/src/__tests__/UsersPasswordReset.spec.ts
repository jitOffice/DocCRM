import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import UsersView from '@/views/admin/UsersView.vue';
import { useAuthStore } from '@/stores/auth';
const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  resetPassword: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
}));
vi.mock('@/services/admin', () => ({
  adminUsersApi: mocks,
  adminDepartmentsApi: {},
  adminRolesApi: {},
}));
vi.mock('tdesign-vue-next', () => ({ MessagePlugin: mocks, DialogPlugin: {} }));
const target = {
  id: 'target',
  displayName: '张三',
  email: 'sales@example.com',
  status: 'ACTIVE',
  roles: [],
  teams: [],
};
const stubs: Record<string, any> = {};
for (const name of ['t-card', 't-form', 't-form-item', 't-space', 't-tag'])
  stubs[name] = { template: '<div><slot/></div>' };
for (const name of ['t-button', 't-link'])
  stubs[name] = { template: '<button @click="$emit(\'click\')"><slot/></button>' };
stubs.AppPageHeader = { template: '<div><slot name="actions"/></div>' };
stubs['t-table'] = {
  inheritAttrs: false,
  props: ['data'],
  template: '<div v-for="row in data" :key="row.id"><slot name="operations" :row="row"/></div>',
};
stubs['t-dialog'] = {
  props: ['visible', 'header', 'confirmBtn'],
  template:
    '<div v-if="visible" role="dialog"><h2>{{header}}</h2><slot/><button :disabled="confirmBtn.disabled" @click="$emit(\'confirm\')">确认</button><button @click="$emit(\'close\')">取消</button></div>',
};
stubs['t-input'] = {
  props: ['modelValue', 'type', 'disabled', 'tips'],
  template:
    '<div><input :type="type" :disabled="disabled" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)"/><span>{{tips}}</span></div>',
};
for (const name of ['t-select', 't-pagination']) stubs[name] = true;
stubs['t-textarea'] = { template: '<textarea/>' };
function setup(role = 'SYS_ADMIN', permission = true) {
  useAuthStore().profile = {
    roles: [{ code: role }],
    permissions: permission ? ['system:user:reset-password'] : [],
  } as any;
  const wrapper = mount(UsersView, { global: { stubs } });
  return { wrapper, state: (wrapper.vm as any).$.setupState };
}
const newPassword = 'Reset-Strong-Password-123!';
beforeEach(() => {
  setActivePinia(createPinia());
  vi.clearAllMocks();
  mocks.list.mockResolvedValue({ items: [target], total: 1 });
  mocks.resetPassword.mockResolvedValue({ success: true });
});
describe('user password reset dialog', () => {
  it('uses real TDesign password visibility controls and clears secrets on dialog cancel', async () => {
    const tdesign = await vi.importActual<typeof import('tdesign-vue-next')>('tdesign-vue-next');
    useAuthStore().profile = {
      roles: [{ code: 'SYS_ADMIN' }],
      permissions: ['system:user:reset-password'],
    } as any;
    const wrapper = mount(UsersView, {
      attachTo: document.body,
      global: {
        stubs: {
          ...stubs,
          't-dialog': tdesign.Dialog,
          't-input': tdesign.Input,
          't-button': tdesign.Button,
        },
      },
    });
    try {
      await flushPromises();
      const state = (wrapper.vm as any).$.setupState;
      state.openPasswordDialog(target);
      await flushPromises();
      const dialog = [...document.body.querySelectorAll('.t-dialog')].find((dialog) =>
        dialog.textContent?.includes('重置用户密码'),
      )!;
      const inputs = dialog.querySelectorAll('input');
      expect(inputs).toHaveLength(2);
      expect([...inputs].map((input) => input.type)).toEqual(['password', 'password']);
      (dialog.querySelector('.t-input__suffix-icon svg') as unknown as HTMLElement).dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
      await flushPromises();
      expect(inputs[0].type).toBe('text');
      expect(inputs[1].type).toBe('password');
      Object.assign(state.passwordForm, { newPassword, confirmPassword: newPassword });
      await flushPromises();
      const cancel = [...dialog.querySelectorAll('button')].find(
        (button) => button.textContent?.trim() === '取消',
      )!;
      cancel.click();
      await flushPromises();
      expect(state.passwordDialogVisible).toBe(false);
      expect(state.passwordForm).toEqual({ newPassword: '', confirmPassword: '' });
    } finally {
      wrapper.unmount();
    }
  }, 15000);
  it.each(['ADMIN', 'DEPARTMENT_MANAGER', 'SALES'])(
    'hides action from %s despite a permission grant',
    async (role) => {
      const { wrapper } = setup(role);
      await flushPromises();
      expect(wrapper.text()).not.toContain('重置密码');
    },
  );
  it('requires the independent permission for SYS_ADMIN', async () => {
    const { wrapper } = setup('SYS_ADMIN', false);
    await flushPromises();
    expect(wrapper.text()).not.toContain('重置密码');
  });
  it('opens target name/email and two hidden password fields', async () => {
    const { wrapper } = setup();
    await flushPromises();
    await wrapper
      .findAll('button')
      .find((b) => b.text() === '重置密码')!
      .trigger('click');
    expect(wrapper.find('[role=dialog]').text()).toContain('张三');
    expect(wrapper.find('[role=dialog]').text()).toContain(target.email);
    expect(wrapper.findAll('[role=dialog] input[type=password]')).toHaveLength(2);
  });
  it.each([
    ['short', 'short'],
    ['x'.repeat(129), 'x'.repeat(129)],
    [newPassword, 'mismatch'],
  ])('blocks invalid or mismatched entries', async (first, second) => {
    const { state, wrapper } = setup();
    await flushPromises();
    state.openPasswordDialog(target);
    Object.assign(state.passwordForm, { newPassword: first, confirmPassword: second });
    await flushPromises();
    expect(wrapper.findAll('[role=dialog] button')[0].attributes('disabled')).toBeDefined();
    await state.submitPasswordReset();
    expect(mocks.resetPassword).not.toHaveBeenCalled();
    expect(mocks.warning).toHaveBeenCalled();
  });
  it('clears secrets on cancel and switching targets', async () => {
    const { state } = setup();
    await flushPromises();
    state.openPasswordDialog(target);
    Object.assign(state.passwordForm, { newPassword, confirmPassword: newPassword });
    state.closePasswordDialog();
    expect(state.passwordForm).toEqual({ newPassword: '', confirmPassword: '' });
    expect(state.passwordTarget).toBeNull();
    state.openPasswordDialog(target);
    state.passwordForm.newPassword = newPassword;
    state.openPasswordDialog({ ...target, id: 'other' });
    expect(state.passwordForm.newPassword).toBe('');
  });
  it('submits once, closes, clears secrets and refreshes users', async () => {
    const { state } = setup();
    await flushPromises();
    state.openPasswordDialog(target);
    Object.assign(state.passwordForm, { newPassword, confirmPassword: newPassword });
    let resolve!: (value: { success: true }) => void;
    mocks.resetPassword.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const first = state.submitPasswordReset();
    await state.submitPasswordReset();
    state.closePasswordDialog();
    expect(state.passwordSubmitting).toBe(true);
    expect(state.passwordDialogVisible).toBe(true);
    expect(mocks.resetPassword).toHaveBeenCalledTimes(1);
    resolve({ success: true });
    await first;
    expect(mocks.resetPassword).toHaveBeenCalledWith(target.id, { newPassword });
    expect(state.passwordDialogVisible).toBe(false);
    expect(state.passwordForm.newPassword).toBe('');
    expect(mocks.list).toHaveBeenCalledTimes(2);
    expect(mocks.success).toHaveBeenCalled();
  });
  it('clears secrets on failure without exposing raw errors', async () => {
    const { state, wrapper } = setup();
    await flushPromises();
    state.openPasswordDialog(target);
    Object.assign(state.passwordForm, { newPassword, confirmPassword: newPassword });
    mocks.resetPassword.mockRejectedValueOnce(new Error(newPassword));
    await state.submitPasswordReset();
    expect(state.passwordSubmitting).toBe(false);
    expect(state.passwordForm.newPassword).toBe('');
    expect(wrapper.text()).not.toContain(newPassword);
    expect(JSON.stringify(mocks.error.mock.calls)).not.toContain(newPassword);
  });
  it.each(['PENDING', 'REJECTED', 'DISABLED', 'LOCKED'])(
    'allows reset without changing %s workflow',
    async (status) => {
      mocks.list.mockResolvedValueOnce({ items: [{ ...target, status }], total: 1 });
      const { wrapper } = setup();
      await flushPromises();
      expect(wrapper.findAll('button').filter((b) => b.text() === '重置密码')).toHaveLength(1);
    },
  );
});
