import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import BusinessOverviewMasonry from '@/components/crm/BusinessOverviewMasonry.vue';
import type { Overview } from '@/services/closeout';

const kinds = [
  'customer',
  'lead',
  'opportunity',
  'quote',
  'contract',
  'receipt',
  'payment',
  'delivery',
  'ticket',
  'success',
];
const sections: Overview['sections'] = Object.fromEntries(
  kinds.map((kind) => [
    kind,
    {
      authorized: true,
      totalVisible: 1,
      current: { count: 1 },
      previous: { count: 0 },
    },
  ]),
);
let resize: (width: number) => void;
const disconnect = vi.fn();
const originalResizeObserver = globalThis.ResizeObserver;

beforeEach(() => {
  disconnect.mockClear();
  globalThis.ResizeObserver = class {
    constructor(callback: ResizeObserverCallback) {
      resize = (width) =>
        callback(
          [{ contentRect: { width } }] as ResizeObserverEntry[],
          this as unknown as ResizeObserver,
        );
    }
    observe() {}
    unobserve() {}
    disconnect = disconnect;
  };
});
afterEach(() => {
  globalThis.ResizeObserver = originalResizeObserver;
});

const render = () =>
  mount(BusinessOverviewMasonry, {
    props: { sections },
    slots: {
      default: '<article :data-kind="params.kind">{{ params.kind }}</article>',
    },
  });

describe('business overview masonry grouping', () => {
  const desktopColumns = [
    ['customer', 'contract', 'ticket'],
    ['lead', 'receipt', 'success'],
    ['opportunity'],
    ['quote', 'delivery', 'payment'],
  ];

  it.each([
    [1600, 4],
    [1280, 4],
    [1279, 3],
    [960, 3],
    [959, 2],
    [600, 2],
    [599, 1],
    [320, 1],
  ])('preserves business grouping within %i px / %i independent columns', async (width, count) => {
    const wrapper = render();
    resize(width);
    await wrapper.vm.$nextTick();
    const columns = wrapper.findAll('.overview-masonry__column');
    expect(columns).toHaveLength(count);
    columns.forEach((column, index) => {
      const expected =
        count === 4
          ? desktopColumns[index]
          : kinds.filter((_, position) => position % count === index);
      expect(column.findAll('article').map((card) => card.attributes('data-kind'))).toEqual(
        expected,
      );
    });
    expect(wrapper.findAll('article')).toHaveLength(kinds.length);
    wrapper.unmount();
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it('places receivables plans below delivery projects in the fourth desktop column', async () => {
    const wrapper = render();
    resize(1600);
    await wrapper.vm.$nextTick();
    const columns = wrapper.findAll('.overview-masonry__column');
    expect(columns[2].findAll('article').map((card) => card.attributes('data-kind'))).toEqual([
      'opportunity',
    ]);
    expect(columns[3].findAll('article').map((card) => card.attributes('data-kind'))).toEqual([
      'quote',
      'delivery',
      'payment',
    ]);
    wrapper.unmount();
  });

  it('reflows the same cards on resize and handles filtered and empty responses without blank columns', async () => {
    const wrapper = render();
    for (const width of [1600, 1100, 800, 375, 1600]) {
      resize(width);
      await wrapper.vm.$nextTick();
      expect(wrapper.findAll('article')).toHaveLength(kinds.length);
    }
    await wrapper.setProps({ sections: { lead: sections.lead } });
    expect(wrapper.findAll('.overview-masonry__column')).toHaveLength(1);
    expect(wrapper.text()).toBe('lead');
    await wrapper.setProps({ sections: {} });
    expect(wrapper.findAll('.overview-masonry__column')).toHaveLength(0);
    expect(wrapper.attributes('style')).toContain('--overview-columns: 1');
    wrapper.unmount();
  });
});
