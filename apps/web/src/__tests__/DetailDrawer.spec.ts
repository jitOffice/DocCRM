import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import DetailDrawer from '@/components/crm/DetailDrawer.vue';

const DrawerStub = {
  props: ['header', 'closeBtn', 'footer', 'visible'],
  template: `
    <div
      data-testid="drawer"
      :data-header="String(header)"
      :data-close-btn="String(closeBtn)"
      :data-footer="String(footer)"
    >
      <div v-if="header" data-testid="drawer-header">{{ header }}</div>
      <button v-if="closeBtn" data-testid="drawer-close">关闭</button>
      <slot />
    </div>
  `,
};

describe('DetailDrawer', () => {
  it('unmounts the slot content when closed', async () => {
    const w = mount(DetailDrawer, {
      props: { visible: true, title: '详情' },
      slots: { default: '<div data-testid="panel">panel</div>' },
      global: { stubs: { 't-drawer': DrawerStub } },
    });
    expect(w.find('[data-testid="panel"]').exists()).toBe(true);
    await w.setProps({ visible: false });
    expect(w.find('[data-testid="panel"]').exists()).toBe(false);
    w.unmount();
  });
  it('removes the duplicate outer title while keeping the close control and detail content', () => {
    const wrapper = mount(DetailDrawer, {
      props: {
        visible: true,
        title: '云杉智造CRM升级线索',
      },
      slots: {
        default: '<section data-testid="detail-card">云杉智造CRM升级线索</section>',
      },
      global: {
        stubs: {
          't-drawer': DrawerStub,
        },
      },
    });

    const drawer = wrapper.get('[data-testid="drawer"]');
    expect(drawer.attributes('data-header')).toBe('false');
    expect(drawer.attributes('data-close-btn')).toBe('true');
    expect(drawer.attributes('data-footer')).toBe('false');
    expect(wrapper.find('[data-testid="drawer-header"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="drawer-close"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="detail-card"]').text()).toBe('云杉智造CRM升级线索');

    wrapper.unmount();
  });
});
