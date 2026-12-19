import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import BusinessDetailHeader from '@/components/crm/BusinessDetailHeader.vue';

describe('BusinessDetailHeader', () => {
  it('shows the record identity, status, update time and only the supplied actions', () => {
    const wrapper = mount(BusinessDetailHeader, {
      props: {
        title: '测试公司',
        updatedAt: '2026/11/19 17:29:18',
      },
      slots: {
        status: '<span data-testid="record-status">合作中</span>',
        default: '<button>移入公海</button><button>关系图谱</button><button>共享权限</button>',
      },
    });

    expect(wrapper.find('.crm-detail-header__name').text()).toBe('测试公司');
    expect(wrapper.find('[data-testid="record-status"]').text()).toBe('合作中');
    expect(wrapper.find('.crm-detail-header__updated').text()).toContain('2026/11/19 17:29:18');
    expect(wrapper.findAll('.crm-detail-header__actions button')).toHaveLength(3);
    expect(wrapper.text()).not.toContain('新增跟进');

    wrapper.unmount();
  });

  it('keeps a small action set compact instead of inserting empty placeholders', () => {
    const wrapper = mount(BusinessDetailHeader, {
      props: { title: '联系人五十', updatedAt: '2026/11/19 17:29:18' },
      slots: {
        default: '<button>关系图谱</button><button>共享权限</button>',
      },
    });

    expect(wrapper.findAll('.crm-detail-header__actions button')).toHaveLength(2);
    expect(wrapper.find('.crm-detail-header__divider').exists()).toBe(true);

    wrapper.unmount();
  });

  it('does not render an empty status placeholder when no status is supplied', () => {
    const wrapper = mount(BusinessDetailHeader, {
      props: { title: '跟进记录' },
      slots: {
        default: '<button>关系图谱</button>',
      },
    });

    expect(wrapper.find('.crm-detail-header__status').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('—');

    wrapper.unmount();
  });
});
