import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { describe, expect, it, vi } from 'vitest';
import TDesign, { Form } from 'tdesign-vue-next';
import { authApi } from '@/services/auth';
import RegisterView from '@/views/RegisterView.vue';

vi.mock('@fingerprintjs/fingerprintjs', () => ({
  default: {
    load: vi.fn().mockResolvedValue({
      get: vi.fn().mockResolvedValue({ visitorId: 'a'.repeat(32) }),
    }),
  },
}));

vi.mock('@/services/auth', () => ({
  authApi: {
    register: vi.fn(),
    precheckRegistration: vi.fn(),
    sendEmailVerificationCode: vi.fn(),
  },
}));

async function prepareVerifiedForm(email = 'person@example.com') {
  const wrapper = await mountRegister();
  vi.mocked(authApi.sendEmailVerificationCode).mockResolvedValue({
    sent: true,
    expiresInSeconds: 600,
    resendAfterSeconds: 60,
  });
  await wrapper.get('input[placeholder="请输入企业邮箱"]').setValue(email);
  await wrapper.get('[data-testid="send-email-verification-code"]').trigger('click');
  await wrapper.get('input[placeholder="请输入 6 位邮箱验证码"]').setValue('123456');
  await wrapper.get('input[placeholder="设置登录密码（至少 12 位）"]').setValue(
    'Strong-Password-123!',
  );
  await wrapper.get('input[placeholder="请输入企业邀请码"]').setValue('jitword168');
  await flushPromises();
  return wrapper;
}

async function mountRegister() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/register', name: 'register', component: RegisterView },
      { path: '/login', name: 'login', component: { template: '<div>login</div>' } },
    ],
  });

  await router.push('/register');
  await router.isReady();

  const wrapper = mount(RegisterView, {
    attachTo: document.body,
    global: {
      plugins: [TDesign, router],
    },
  });
  await flushPromises();
  return wrapper;
}

describe('RegisterView', () => {
  it('renders the enterprise invitation registration form and waits for browser fingerprint readiness', async () => {
    const wrapper = await mountRegister();

    expect(wrapper.text()).toContain('注册账号');
    expect(wrapper.text()).not.toContain('创建企业账号');
    expect(wrapper.find('.register-brand').exists()).toBe(true);
    expect(wrapper.find('.auth-brand__visual img').attributes('src')).toBe(
      '/doccrm-login-hero.png',
    );
    expect(wrapper.findAll('.auth-brand__capability')).toHaveLength(4);
    expect(wrapper.text()).toContain('客户经营');
    expect(wrapper.text()).toContain('文档沉淀');
    expect(wrapper.text()).toContain('关系洞察');
    expect(wrapper.text()).toContain('业务协同');
    expect(wrapper.find('input[placeholder="请输入真实姓名"]').exists()).toBe(false);
    expect(wrapper.find('input[placeholder="请输入企业邮箱"]').exists()).toBe(true);
    expect(wrapper.find('input[placeholder="请输入 6 位邮箱验证码"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="send-email-verification-code"]').exists()).toBe(true);
    expect(wrapper.find('input[placeholder="设置登录密码（至少 12 位）"]').exists()).toBe(true);
    expect(wrapper.find('input[placeholder="请再次输入密码"]').exists()).toBe(false);
    expect(wrapper.find('input[placeholder="请输入企业邀请码"]').exists()).toBe(true);
    expect(wrapper.text()).not.toContain('浏览器设备校验已就绪');
    expect(wrapper.text()).not.toContain('同一浏览器环境仅允许成功注册一次');
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeUndefined();
    expect(wrapper.text()).toContain('提交后账号将进入待审核状态');
    expect(wrapper.get('[data-testid="invite-code-help"]').text()).toContain('获取邀请码');
    wrapper.unmount();
  });

  it('rejects malformed email values in the registration form', async () => {
    const wrapper = await mountRegister();
    const emailInput = wrapper.get('input[placeholder="请输入企业邮箱"]');
    const form = wrapper.findComponent(Form);
    const validate = (
      form.vm as unknown as {
        validate: (params: { fields: string[]; trigger: 'all' }) => Promise<unknown>;
      }
    ).validate;

    await emailInput.setValue('just-some-text');
    const invalidResult = await validate({ fields: ['email'], trigger: 'all' });
    expect(invalidResult).not.toBe(true);

    await emailInput.setValue('person@example.com');
    const validResult = await validate({ fields: ['email'], trigger: 'all' });
    expect(validResult).toBe(true);

    wrapper.unmount();
  });

  it('sends an email verification code and starts the resend countdown', async () => {
    vi.mocked(authApi.sendEmailVerificationCode).mockResolvedValue({
      sent: true,
      expiresInSeconds: 600,
      resendAfterSeconds: 60,
    });
    const wrapper = await mountRegister();

    await wrapper.get('input[placeholder="请输入企业邮箱"]').setValue('person@example.com');
    await wrapper.get('[data-testid="send-email-verification-code"]').trigger('click');
    await flushPromises();

    expect(authApi.sendEmailVerificationCode).toHaveBeenCalledWith('person@example.com');
    expect(wrapper.text()).toContain('验证码已发送至 person@example.com');
    expect(wrapper.get('[data-testid="send-email-verification-code"]').text()).toContain(
      '60 秒后重发',
    );

    wrapper.unmount();
  });

  it('shows the pending-review notice and blocks repeat submission', async () => {
    vi.mocked(authApi.precheckRegistration).mockResolvedValue({
      state: 'PENDING',
      canSubmit: false,
      message: '您的注册申请正在审核中，请耐心等待管理员审核。',
    });
    const wrapper = await prepareVerifiedForm();
    await wrapper.get('input[placeholder="请输入 6 位邮箱验证码"]').trigger('blur');
    await flushPromises();

    expect(wrapper.text()).toContain('您的注册申请正在审核中，请耐心等待管理员审核。');
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined();
    expect(authApi.register).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('shows the already-registered notice and blocks repeat registration', async () => {
    vi.mocked(authApi.precheckRegistration).mockResolvedValue({
      state: 'APPROVED',
      canSubmit: false,
      message: '该邮箱已注册，请直接登录。',
    });
    const wrapper = await prepareVerifiedForm();
    await wrapper.get('input[placeholder="请输入 6 位邮箱验证码"]').trigger('blur');
    await flushPromises();

    expect(wrapper.text()).toContain('该邮箱已注册，请直接登录。');
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined();
    wrapper.unmount();
  });

  it('allows a rejected account to reapply and shows the resubmission result', async () => {
    vi.mocked(authApi.precheckRegistration).mockResolvedValue({
      state: 'REJECTED',
      canSubmit: true,
      message: '该账号此前审核未通过，您可以重新提交注册申请。',
    });
    vi.mocked(authApi.register).mockResolvedValue({
      registered: true,
      pendingApproval: true,
      resubmitted: true,
    });
    const wrapper = await prepareVerifiedForm();
    await wrapper.get('input[placeholder="请输入 6 位邮箱验证码"]').trigger('blur');
    await flushPromises();

    expect(wrapper.text()).toContain('该账号此前审核未通过，您可以重新提交注册申请。');
    expect(wrapper.get('button[type="submit"]').text()).toContain('重新提交审核');

    await (wrapper.vm as unknown as { $: { setupState: { handleSubmit: (context: { validateResult: boolean }) => Promise<void> } } }).$.setupState.handleSubmit(
      { validateResult: true },
    );
    await flushPromises();

    expect(authApi.register).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'person@example.com', invitationCode: 'jitword168' }),
    );
    expect(wrapper.text()).toContain('重新提交成功，请等待管理员审核。');
    wrapper.unmount();
  });

  it('shows a readable message when registration fails', async () => {
    vi.mocked(authApi.precheckRegistration).mockResolvedValue({
      state: 'NEW',
      canSubmit: true,
      message: '',
    });
    vi.mocked(authApi.register).mockRejectedValue(new Error('注册服务暂不可用，请稍后重试'));
    const wrapper = await prepareVerifiedForm();
    await (wrapper.vm as unknown as { $: { setupState: { handleSubmit: (context: { validateResult: boolean }) => Promise<void> } } }).$.setupState.handleSubmit(
      { validateResult: true },
    );
    await flushPromises();

    expect(wrapper.text()).toContain('注册服务暂不可用，请稍后重试');
    wrapper.unmount();
  });

  it('opens the WeChat invitation-code guide from the registration form', async () => {
    const wrapper = await mountRegister();

    await wrapper.get('[data-testid="invite-code-help"]').trigger('click');
    await flushPromises();

    expect(document.body.textContent).toContain('扫码获取邀请码');
    expect(document.body.textContent).toContain('微信扫码关注公众号');
    expect(document.body.textContent).toContain('DocCRM');
    expect(document.body.textContent).toContain('将邀请码填入上方输入框');
    expect(wrapper.find('.t-dialog').exists()).toBe(false);
    expect(wrapper.get('.register-invite-anchor').find('.register-invite-popover').exists()).toBe(
      true,
    );
    expect(
      document.body.querySelector('img[alt="DocCRM微信公众号二维码"]')?.getAttribute('src'),
    ).toBe('/invite-code-wechat.jpg');

    await wrapper.get('.register-invite-close').trigger('click');
    await flushPromises();
    expect(wrapper.find('.register-invite-popover').exists()).toBe(false);

    wrapper.unmount();
  });
});
