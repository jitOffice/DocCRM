import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import AppHeader from '@/components/crm/AppHeader.vue';

const AppearanceDrawerStub = {
  props: ['visible'],
  template: '<div data-testid="appearance-drawer" :data-visible="String(visible)" />',
};

const ButtonStub = {
  inheritAttrs: false,
  template: '<button v-bind="$attrs"><slot /></button>',
};

describe('application header appearance entry', () => {
  it('places the appearance control before notifications and opens the settings drawer', async () => {
    const wrapper = mount(AppHeader, {
      props: {
        collapsed: false,
        pageTitle: 'AI 工作台',
        displayName: '演示用户',
      },
      global: {
        stubs: {
          't-header': { template: '<header><slot /></header>' },
          't-button': ButtonStub,
          't-dropdown': { template: '<div><slot /></div>' },
          't-avatar': { template: '<span><slot /></span>' },
          NotificationBell: { template: '<div data-testid="notification-bell" />' },
          AppearanceSettingsDrawer: AppearanceDrawerStub,
        },
      },
    });

    const right = wrapper.find('.app-header__right');
    const controls = right.findAll('button');

    expect(controls[0].attributes('aria-label')).toBe('外观设置');
    expect(right.find('[data-testid="notification-bell"]').exists()).toBe(true);

    const userContent = right.find('.app-user__content');
    const userIdentity = right.find('.app-user__identity');
    expect(userContent.exists()).toBe(true);
    expect(userIdentity.exists()).toBe(true);
    expect(userIdentity.element.tagName).toBe('SPAN');
    expect(userIdentity.classes()).toContain('app-user__identity');
    expect(userIdentity.find('.app-user__avatar').exists()).toBe(true);
    expect(userIdentity.find('.app-user__name').text()).toBe('演示用户');
    expect(userContent.find('.app-user__icon').exists()).toBe(true);

    await controls[0].trigger('click');

    expect(wrapper.find('[data-testid="appearance-drawer"]').attributes('data-visible')).toBe(
      'true',
    );

    wrapper.unmount();
  });
});
