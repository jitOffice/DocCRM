import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TDesign from 'tdesign-vue-next';
import { authApi } from '@/services/auth';
import ForgotPasswordView from '@/views/ForgotPasswordView.vue';
import { routes } from '@/router/routes';
vi.mock('@/services/auth', () => ({
  authApi: {
    requestPasswordReset: vi.fn(),
    verifyPasswordReset: vi.fn(),
    confirmPasswordReset: vi.fn(),
  },
}));
const notice = '如果该邮箱对应可找回的账号，我们已发送验证码，请查收邮箱。';
let wrapper: VueWrapper;
async function setup() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/forgot-password', component: ForgotPasswordView },
      { path: '/login', component: { template: '<div>login</div>' } },
    ],
  });
  await router.push('/forgot-password');
  await router.isReady();
  wrapper = mount(ForgotPasswordView, {
    attachTo: document.body,
    global: { plugins: [TDesign, router] },
  });
  await flushPromises();
  return { wrapper, router };
}
async function send() {
  await wrapper.get('input[name="reset-email"]').setValue('person@example.com');
  await wrapper.get('form').trigger('submit');
  await flushPromises();
}
async function verify() {
  await send();
  await wrapper.get('input[name="reset-code"]').setValue('123456');
  await wrapper.get('form').trigger('submit');
  await flushPromises();
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(authApi.requestPasswordReset).mockResolvedValue({
    message: notice,
    expiresInSeconds: 600,
    resendAfterSeconds: 60,
  });
  vi.mocked(authApi.verifyPasswordReset).mockResolvedValue({
    resetToken: 't'.repeat(43),
    expiresInSeconds: 300,
  });
  vi.mocked(authApi.confirmPasswordReset).mockResolvedValue({
    success: true,
    message: '密码重置成功，请使用新密码登录。',
  });
});
afterEach(() => {
  wrapper?.unmount();
  vi.useRealTimers();
});
describe('ForgotPasswordView', () => {
  it('defines a public standalone route with the existing brand panel', async () => {
    await setup();
    expect(routes.find((r) => r.path === '/forgot-password')?.meta?.requiresAuth).toBe(false);
    expect(wrapper.find('.auth-brand').exists()).toBe(true);
    expect(wrapper.text()).toContain('找回密码');
  });
  it('validates email live and blocks malformed requests', async () => {
    await setup();
    await wrapper.get('input').setValue('invalid');
    expect(wrapper.text()).toContain('请输入有效的邮箱地址');
    await wrapper.get('form').trigger('submit');
    expect(authApi.requestPasswordReset).not.toHaveBeenCalled();
  });
  it('requests code without step badges or helper paragraphs', async () => {
    await setup();
    expect(wrapper.find('.reset-progress').exists()).toBe(false);
    expect(wrapper.find('.reset-card__header p').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('步骤');
    await send();
    expect(authApi.requestPasswordReset).toHaveBeenCalledWith('person@example.com');
    expect(wrapper.text()).toContain(notice);
    expect(wrapper.find('.reset-progress').exists()).toBe(false);
    expect(wrapper.find('.reset-card__header p').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('步骤');
    expect(wrapper.text()).not.toContain('person@example.com');
  });
  it('shows a muted non-interactive countdown before allowing resend', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] });
    await setup();
    await send();
    expect(wrapper.get('[data-testid="resend-countdown"]').text()).toBe('60 秒后重发');
    expect(wrapper.get('[data-testid="resend-countdown"]').classes()).toContain('reset-countdown');
    expect(wrapper.find('[data-testid="resend-code"]').exists()).toBe(false);
    await vi.advanceTimersByTimeAsync(60000);
    expect(wrapper.get('[data-testid="resend-code"]').text()).toBe('重新发送验证码');
    await wrapper.get('[data-testid="resend-code"]').trigger('click');
    await flushPromises();
    expect(authApi.requestPasswordReset).toHaveBeenCalledTimes(2);
  });
  it('rejects invalid code format before verifying', async () => {
    await setup();
    await send();
    await wrapper.get('input').setValue('abc');
    await wrapper.get('form').trigger('submit');
    expect(wrapper.text()).toContain('请输入 6 位邮箱验证码');
    expect(authApi.verifyPasswordReset).not.toHaveBeenCalled();
  });
  it('shows server verification failure briefly and prevents further locked attempts', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] });
    vi.mocked(authApi.verifyPasswordReset).mockRejectedValue(
      new Error('验证码错误次数过多，请重新获取验证码'),
    );
    await setup();
    await verify();
    expect(wrapper.text()).toContain('错误次数过多');
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined();
    await vi.advanceTimersByTimeAsync(4000);
    expect(wrapper.find('.reset-alert[role="alert"]').exists()).toBe(false);
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined();
  });
  it('advances only after verification succeeds', async () => {
    await setup();
    await verify();
    expect(authApi.verifyPasswordReset).toHaveBeenCalledWith('person@example.com', '123456');
    expect(wrapper.find('input[name="reset-password"]').exists()).toBe(true);
  });
  it('requires a nonempty password and matching confirmation', async () => {
    await setup();
    await verify();
    await wrapper.get('form').trigger('submit');
    expect(wrapper.text()).toContain('请输入新密码');
    await wrapper.get('input[name="reset-password"]').setValue('Strong-Password-123!');
    await wrapper.get('input[name="reset-confirmation"]').setValue('Mismatch-Password');
    await wrapper.get('form').trigger('submit');
    expect(wrapper.text()).toContain('两次输入的密码不一致');
    expect(authApi.confirmPasswordReset).not.toHaveBeenCalled();
  });
  it('shows the same 12–128 character password limit as registration', async () => {
    await setup();
    await verify();
    await wrapper.get('input[name="reset-password"]').setValue('short');
    expect(wrapper.text()).toContain('密码长度须为 12–128 位');
  });
  it('uses the existing password visibility toggle', async () => {
    await setup();
    await verify();
    const input = wrapper.get('input[name="reset-password"]');
    expect(input.attributes('type')).toBe('password');
    const toggle = wrapper.findAll('.t-input__suffix').find((x) => x.find('svg').exists());
    expect(toggle).toBeDefined();
    await toggle!.get('svg').trigger('click');
    expect(input.attributes('type')).toBe('text');
  });
  it('submits token and password once, displays success and returns to login', async () => {
    const { router } = await setup();
    await verify();
    await wrapper.get('input[name="reset-password"]').setValue('Strong-Password-123!');
    await wrapper.get('input[name="reset-confirmation"]').setValue('Strong-Password-123!');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(authApi.confirmPasswordReset).toHaveBeenCalledWith(
      't'.repeat(43),
      'Strong-Password-123!',
    );
    expect(wrapper.text()).toContain('密码重置成功，请使用新密码登录。');
    await wrapper.get('a[href="/login"]').trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.path).toBe('/login');
  });
  it('expires the in-memory token and offers a fresh challenge', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    await setup();
    await verify();
    await vi.advanceTimersByTimeAsync(300000);
    expect(wrapper.text()).toContain('重置凭证已过期');
    expect(wrapper.text()).toContain('重新获取验证码');
  });
  it('automatically hides the successful delivery notice after four seconds', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] });
    await setup();
    await send();
    expect(wrapper.find('.reset-alert').text()).toContain(notice);
    await vi.advanceTimersByTimeAsync(4000);
    expect(wrapper.find('.reset-alert').exists()).toBe(false);
    expect(wrapper.find('input[name="reset-code"]').exists()).toBe(true);
  });
  it('does not advance when code delivery request fails', async () => {
    vi.mocked(authApi.requestPasswordReset).mockRejectedValue(new Error('网络连接失败'));
    await setup();
    await send();
    expect(wrapper.text()).toContain('网络连接失败');
    expect(wrapper.find('input[name="reset-email"]').exists()).toBe(true);
  });
});
