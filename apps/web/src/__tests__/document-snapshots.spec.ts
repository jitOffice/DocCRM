import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import Panel from '@/components/crm/DocumentSnapshotsPanel.vue';
import {
  createSnapshotEventKey,
  snapshotsApi,
  snapshotEditorJson,
  snapshotEditorText,
} from '@/services/document-snapshots';
vi.mock('@/services/document-snapshots', async (original) => ({
  ...(await original<typeof import('@/services/document-snapshots')>()),
  snapshotsApi: {
    list: vi.fn(),
    detail: vi.fn(),
    comments: vi.fn(),
    diff: vi.fn(),
    restore: vi.fn(),
    comment: vi.fn(),
  },
}));
let wrapper: ReturnType<typeof mount>;
const row = {
  id: 'snapshot-1',
  version: 1,
  sha256: 'hash',
  byteSize: 123,
  source: 'SERVER_EXPORT_VERIFIED',
  current: true,
  createdByName: '当前作者',
  createdAt: '2026-11-17T00:00:00Z',
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(snapshotsApi.list).mockResolvedValue({ items: [row], currentVersion: 1 });
  vi.mocked(snapshotsApi.detail).mockResolvedValue({ ...row, text: '合同正文' });
  vi.mocked(snapshotsApi.comments).mockResolvedValue({
    items: [
      {
        id: 'comment',
        snapshotId: row.id,
        parentId: null,
        quote: '正文',
        start: 2,
        body: '请核对',
        createdByName: '批注作者',
        createdAt: row.createdAt,
      },
    ],
  });
});
afterEach(() => wrapper?.unmount());
const open = async (canManage = true) => {
  wrapper = mount(Panel, {
    props: { bindingId: 'binding', canManage },
    global: {
      stubs: {
        't-alert': { props: ['message'], template: '<p>{{message}}</p>' },
        't-button': { template: '<button><slot /></button>' },
      },
    },
  });
  await flushPromises();
  return wrapper;
};
describe('CRM version and business-comment UI (offline)', () => {
  it('shows real returned versions, detail, author, timestamp and a separate CRM source', async () => {
    const w = await open();
    expect(w.text()).toContain('当前作者');
    await w.find('.snapshot-version').trigger('click');
    await flushPromises();
    expect(w.text()).toContain('合同正文');
    expect(w.text()).toContain('批注作者');
    expect(w.text()).toContain('JitWord 原生版本');
    await w
      .findAll('button')
      .find((b) => b.text() === '定位版本原文')!
      .trigger('click');
    expect(w.find('mark').text()).toBe('正文');
  });
  it('compares text and restores explicitly as a CRM snapshot', async () => {
    const w = await open();
    await w.find('.snapshot-version').trigger('click');
    await flushPromises();
    vi.mocked(snapshotsApi.diff).mockResolvedValue({
      changes: [{ type: 'add', text: '新增正文' }],
    });
    await w.find('select').setValue(row.id);
    await w
      .findAll('button')
      .find((b) => b.text() === '比较正文')!
      .trigger('click');
    await flushPromises();
    expect(w.text()).toContain('新增正文');
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.mocked(snapshotsApi.restore).mockResolvedValue({ message: '已恢复 CRM 快照' });
    await w
      .findAll('button')
      .find((b) => b.text() === '恢复 CRM 快照')!
      .trigger('click');
    await flushPromises();
    expect(snapshotsApi.restore).toHaveBeenCalledWith('binding', row.id, 1);
  });
  it('does not render write actions for readers, and shows Chinese permission failures', async () => {
    const w = await open(false);
    await w.find('.snapshot-version').trigger('click');
    await flushPromises();
    expect(w.text()).not.toContain('恢复 CRM 快照');
    expect(w.find('textarea').exists()).toBe(false);
    vi.mocked(snapshotsApi.detail).mockRejectedValue(Error('Axios stack secret'));
    await w.find('.snapshot-version').trigger('click');
    await flushPromises();
    expect(w.text()).toContain('正文读取失败');
    expect(w.text()).not.toContain('Axios');
  });
  it('creates a UUID v4 idempotency key without relying on crypto.randomUUID', () => {
    const randomValues = vi.spyOn(globalThis.crypto, 'getRandomValues');
    const key = createSnapshotEventKey();

    expect(randomValues).toHaveBeenCalledTimes(1);
    expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    randomValues.mockRestore();
  });
  it('reads the real SDK document from nested wrappers and skips empty wrapper fields', () => {
    const document = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: '合同正文' }] }],
    };
    const sdkResponse = { json: null, result: { json: document }, text: '合同正文' };

    expect(snapshotEditorText(sdkResponse)).toBe('合同正文');
    expect(snapshotEditorJson(sdkResponse)).toBe(JSON.stringify(document));
  });
  it('keeps browser SDK observations distinct from server save confirmation', () => {
    expect(
      snapshotEditorText({
        result: {
          json: {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: '合同正文' }] }],
          },
        },
      }),
    ).toBe('合同正文');
    expect(() =>
      snapshotEditorText({ json: { type: 'doc', content: [{ type: 'image' }] } }),
    ).toThrow();
  });
});
