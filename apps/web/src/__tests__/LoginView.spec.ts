import { describe, expect, it } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia } from 'pinia';
import TDesign from 'tdesign-vue-next';
import { createMemoryHistory, createRouter } from 'vue-router';
import LoginView from '@/views/LoginView.vue';

async function mountLogin() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/login',
        name: 'login',
        component: LoginView,
      },
      {
        path: '/forgot-password',
        component: { template: '<div>找回密码</div>' },
      },
      {
        path: '/register',
        name: 'register',
        component: { template: '<div>register</div>' },
      },
      {
        path: '/workspace',
        name: 'workspace',
        component: { template: '<div>workspace</div>' },
      },
    ],
  });

  await router.push('/login');
  await router.isReady();

  return mount(LoginView, {
    global: {
      plugins: [createPinia(), TDesign, router],
    },
  });
}

describe('LoginView', () => {
  it('links the forgot-password entry to the public reset route', async () => {
    const wrapper = await mountLogin();
    const link = wrapper.get('a[href="/forgot-password"]');
    expect(link.text()).toBe('忘记密码？');
    await link.trigger('click');
    await flushPromises();
    expect((wrapper.vm as any).$router.currentRoute.value.path).toBe('/forgot-password');
    wrapper.unmount();
  });
  it('renders the DocCRM login form with TDesign inputs', async () => {
    const wrapper = await mountLogin();

    expect(wrapper.text()).toContain('登录 DocCRM');
    expect(wrapper.text()).toContain('智联客户平台');
    const logo = wrapper.find('.login-brand__mark');
    expect(logo.element.tagName).toBe('IMG');
    expect(logo.attributes('src')).toBe('/doccrm-logo.png');
    expect(logo.attributes('alt')).toBe('DocCRM 标志');
    expect(wrapper.find('.auth-brand__visual img').attributes('src')).toBe(
      '/doccrm-login-hero.png',
    );
    expect(wrapper.findAll('.auth-brand__capability')).toHaveLength(4);
    expect(wrapper.text()).toContain('客户经营');
    expect(wrapper.text()).toContain('文档沉淀');
    expect(wrapper.text()).toContain('关系洞察');
    expect(wrapper.text()).toContain('业务协同');
    expect(wrapper.findAll('input')).toHaveLength(2);
    expect(wrapper.find('button[type="submit"]').exists()).toBe(true);
    expect(wrapper.text()).not.toContain('如需账号或访问权限，请联系企业管理员。');
    expect(wrapper.text()).toContain('使用邀请码注册');
  });

  it('does not render credentials or mock login state', async () => {
    const wrapper = await mountLogin();
    const html = wrapper.html();
    const passwordInput = wrapper.find('input[type="password"]');

    expect(passwordInput.exists()).toBe(true);
    expect((passwordInput.element as HTMLInputElement).value).toBe('');
    expect(html).not.toContain('SEED_ADMIN_PASSWORD=');
    expect(html).not.toContain('mock');
  });
});
