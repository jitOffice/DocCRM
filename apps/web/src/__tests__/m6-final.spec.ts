import { describe, it, expect, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import TDesign, { Select } from 'tdesign-vue-next';
import RemoteRecordSelect from '@/components/crm/RemoteRecordSelect.vue';
describe('remote business selector regressions', () => {
  it('keeps an existing selected record while searching another server page', async () => {
    const load = vi.fn(async (q: string) => ({
      items: q
        ? [{ value: 'other', label: '其他记录' }]
        : [{ value: 'selected', label: '已选真实记录' }],
      total: 160,
    }));
    const w = mount(RemoteRecordSelect, {
      props: { scopeKey: 'customer', modelValue: 'selected', loadPage: load },
      global: { plugins: [TDesign] },
    });
    await flushPromises();
    w.findComponent(Select).vm.$emit('search', '远程搜索');
    await flushPromises();
    expect(load).toHaveBeenLastCalledWith('远程搜索', 1);
    expect(w.findComponent(Select).props('options')).toEqual(
      expect.arrayContaining([{ value: 'selected', label: '已选真实记录' }]),
    );
    w.unmount();
  });
  it('ignores a stale response after switching the parent customer', async () => {
    let finish!: (v: { items: { value: string; label: string }[]; total: number }) => void;
    const load = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            finish = r;
          }),
      )
      .mockResolvedValue({ items: [{ value: 'new', label: '新客户记录' }], total: 1 });
    const w = mount(RemoteRecordSelect, {
      props: { scopeKey: 'old', loadPage: load },
      global: { plugins: [TDesign] },
    });
    await w.setProps({ scopeKey: 'new' });
    await flushPromises();
    finish({ items: [{ value: 'old', label: '旧客户记录' }], total: 300 });
    await flushPromises();
    expect(w.findComponent(Select).props('options')).toEqual([
      { value: 'new', label: '新客户记录' },
    ]);
    w.unmount();
  });
  it('loads the next server page on scroll and preserves disabled customer selection', async () => {
    const load = vi.fn(async (_q: string, page: number) => ({
      items: [{ value: 'customer-' + page, label: '客户第' + page + '页' }],
      total: 155,
    }));
    const w = mount(RemoteRecordSelect, {
      props: { scopeKey: 'ticket', disabled: true, loadPage: load },
      global: { plugins: [TDesign] },
    });
    await flushPromises();
    const select = w.findComponent(Select);
    expect(select.props('disabled')).toBe(true);
    const popupProps = select.props('popupProps') as { onScrollToBottom: () => void };
    popupProps.onScrollToBottom();
    await flushPromises();
    expect(load).toHaveBeenLastCalledWith('', 2);
    expect(select.props('options')).toEqual([
      { value: 'customer-1', label: '客户第1页' },
      { value: 'customer-2', label: '客户第2页' },
    ]);
    w.unmount();
  });

  it('deduplicates overlapping server pages and stops once all records are loaded', async () => {
    const load = vi
      .fn()
      .mockResolvedValueOnce({
        items: [
          { value: 'one', label: '第一条' },
          { value: 'two', label: '第二条' },
        ],
        total: 3,
      })
      .mockResolvedValueOnce({
        items: [
          { value: 'two', label: '第二条' },
          { value: 'three', label: '第三条' },
        ],
        total: 3,
      });
    const w = mount(RemoteRecordSelect, {
      props: { scopeKey: 'dedupe', loadPage: load },
      global: { plugins: [TDesign] },
    });
    await flushPromises();
    const select = w.findComponent(Select);
    const popupProps = select.props('popupProps') as { onScrollToBottom: () => void };
    popupProps.onScrollToBottom();
    await flushPromises();

    expect(select.props('options')).toEqual([
      { value: 'one', label: '第一条' },
      { value: 'two', label: '第二条' },
      { value: 'three', label: '第三条' },
    ]);
    expect(select.props('panelBottomContent')).toBeUndefined();

    popupProps.onScrollToBottom();
    await flushPromises();
    expect(load).toHaveBeenCalledTimes(2);
    w.unmount();
  });
});
