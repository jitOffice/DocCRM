import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import AppSidebar from '@/components/crm/AppSidebar.vue';
import { buildNavigationGroups } from '@/config/navigation';

const MenuStub = {
  props: ['value', 'collapsed'],
  emits: ['change'],
  template: '<nav class="menu-stub" :data-active="value"><slot /></nav>',
};

const MenuGroupStub = {
  props: ['title'],
  template: '<section class="menu-group-stub" :data-title="title"><slot /></section>',
};

const MenuItemStub = {
  props: ['value'],
  template:
    '<button class="menu-item-stub" :data-value="value"><slot name="icon" /><slot /></button>',
};

const stubs = {
  't-aside': {
    props: ['width'],
    template: '<aside class="aside-stub" :data-width="width"><slot /></aside>',
  },
  't-menu': MenuStub,
  't-menu-group': MenuGroupStub,
  't-menu-item': MenuItemStub,
};

function mountSidebar(collapsed = false, groups = buildNavigationGroups(() => true)) {
  return mount(AppSidebar, {
    props: {
      collapsed,
      activeMenu: '/crm/leads',
      groups,
    },
    global: { stubs },
  });
}

describe('AppSidebar navigation rendering', () => {
  it('renders the workspace first and follows the configured group order', () => {
    const wrapper = mountSidebar();

    expect(wrapper.findAll('.menu-item-stub').map((item) => item.attributes('data-value'))).toEqual(
      [
        '/workspace',
        '/crm/leads',
        '/crm/lifecycle',
        '/crm/customers',
        '/crm/contacts',
        '/crm/activities',
        '/crm/opportunities',
        '/crm/tasks',
        '/finance/quotes',
        '/finance/contracts',
        '/approvals/inbox',
        '/approvals/initiated',
        '/approvals/processed',
        '/finance/payments',
        '/documents',
        '/ai',
        '/intelligence',
        '/graph',
        '/business-overview',
        '/customer-success',
        '/service/tickets',
        '/delivery',
        '/admin/departments',
        '/admin/users',
        '/admin/roles',
        '/approvals/templates',
        '/admin/ai-providers',
        '/admin/graph',
        '/admin/audit-logs',
      ],
    );
    expect(
      wrapper.findAll('.menu-group-stub').map((group) => group.attributes('data-title')),
    ).toEqual(['客户经营', '合同与回款', '文档与智能', '经营分析', '客户运营', '系统管理']);
    expect(wrapper.find('.menu-stub').attributes('data-active')).toBe('/crm/leads');
  });

  it('hides empty groups and keeps only the workspace entry', () => {
    const wrapper = mountSidebar(
      false,
      buildNavigationGroups(() => false),
    );

    expect(wrapper.findAll('.menu-group-stub')).toHaveLength(0);
    expect(wrapper.findAll('.menu-item-stub').map((item) => item.attributes('data-value'))).toEqual(
      ['/workspace'],
    );
  });

  it('keeps all entries usable in collapsed mode without group headings', () => {
    const wrapper = mountSidebar(true);

    expect(wrapper.findAll('.menu-group-stub')).toHaveLength(0);
    expect(wrapper.find('.aside-stub').attributes('data-width')).toBe('64px');
    expect(wrapper.findAll('.menu-item-stub')).toHaveLength(29);
  });
});
