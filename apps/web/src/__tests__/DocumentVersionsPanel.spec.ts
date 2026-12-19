import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import DocumentVersionsPanel from '@/components/crm/DocumentVersionsPanel.vue';
import { snapshotsApi } from '@/services/document-snapshots';
import { renderAsync } from 'docx-preview';

vi.mock('@/services/document-snapshots', () => ({
  snapshotsApi: {
    list: vi.fn(),
    detail: vi.fn(),
    file: vi.fn(),
    comments: vi.fn(),
    diff: vi.fn(),
    restore: vi.fn(),
    comment: vi.fn(),
  },
}));
vi.mock('docx-preview', () => ({
  renderAsync: vi.fn().mockResolvedValue(undefined),
}));

const row = {
  id: 'snapshot-1',
  version: 3,
  sha256: 'a'.repeat(64),
  byteSize: 2048,
  createdByName: '当前用户',
  createdAt: '2026-11-19T01:00:00.000Z',
  source: 'EDITOR_CONTENT_RENDERED',
  current: true,
};
const comment = {
  id: 'comment-1',
  snapshotId: 'snapshot-1',
  parentId: null,
  quote: '合同正文',
  start: 0,
  body: '请核对付款条款',
  createdByName: '业务经理',
  createdAt: '2026-11-19T01:10:00.000Z',
};
let wrapper: ReturnType<typeof mount> | undefined;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('confirm', vi.fn().mockReturnValue(true));
  vi.mocked(snapshotsApi.list).mockResolvedValue({ items: [row], currentVersion: 3 });
  vi.mocked(snapshotsApi.detail).mockResolvedValue({ ...row, text: '合同正文' });
  vi.mocked(snapshotsApi.file).mockResolvedValue(new Blob(['verified-docx']));
  vi.mocked(snapshotsApi.comments).mockResolvedValue({ items: [comment] });
  vi.mocked(snapshotsApi.diff).mockResolvedValue({
    changes: [{ type: 'add', text: '新增条款' }],
  });
  vi.mocked(snapshotsApi.restore).mockResolvedValue({ message: '已恢复为新版本' });
  vi.mocked(snapshotsApi.comment).mockResolvedValue(comment);
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  vi.unstubAllGlobals();
});

function mountPanel() {
  wrapper = mount(DocumentVersionsPanel, {
    props: {
      bindingId: 'binding-1',
      documentName: '测试合同.docx',
      canManage: true,
    },
    global: {
      stubs: {
        't-alert': { props: ['message'], template: '<p>{{ message }}</p>' },
        't-button': {
          template: '<button @click="$emit(\'click\')"><slot /></button>',
        },
        't-dialog': {
          props: ['visible', 'header'],
          template: '<div v-if="visible" class="dialog"><slot /></div>',
        },
        't-loading': { template: '<span>loading</span>' },
        't-textarea': {
          props: ['modelValue'],
          emits: ['update:modelValue'],
          template:
            '<textarea :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
        },
      },
    },
  });
  return wrapper;
}

describe('business document version ledger', () => {
  it('aborts old version requests on rebinding and on unmount', async () => {
    let finish!: (value: Awaited<ReturnType<typeof snapshotsApi.list>>) => void;
    vi.mocked(snapshotsApi.list).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const w = mountPanel();
    const oldSignal = vi.mocked(snapshotsApi.list).mock.calls[0][1]!.signal!;
    await w.setProps({ bindingId: 'binding-2' });
    await flushPromises();
    expect(oldSignal.aborted).toBe(true);
    finish({items: [{...row,version:99}],currentVersion:99});
    await flushPromises();
    expect(w.text()).not.toContain('V99');
    const currentSignal = vi.mocked(snapshotsApi.list).mock.calls.at(-1)![1]!.signal!;
    w.unmount(); wrapper = undefined;
    expect(currentSignal.aborted).toBe(true);
  });
  it('shows the verified version metadata in the business detail page', async () => {
    const w = mountPanel();
    await flushPromises();
    expect(snapshotsApi.list).toHaveBeenCalledWith('binding-1', { signal: expect.any(AbortSignal) });
    expect(w.text()).toContain('V3');
    expect(w.text()).toContain('a'.repeat(64));
    expect(w.text()).toContain('2.0 KB');
    expect(w.text()).toContain('在线编辑自动入库');
    expect(w.text()).toContain('当前用户');
    expect(w.text()).toContain('预览');
    expect(w.text()).toContain('详情');
  });

  it('previews the exact stored DOCX through the permission-checked file endpoint', async () => {
    const w = mountPanel();
    await flushPromises();
    await w
      .findAll('button')
      .find((button) => button.text() === '预览')!
      .trigger('click');
    await flushPromises();
    expect(snapshotsApi.file).toHaveBeenCalledWith('binding-1', 'snapshot-1');
    expect(renderAsync).toHaveBeenCalledWith(
      expect.any(Blob),
      expect.any(HTMLDivElement),
      expect.any(HTMLDivElement),
      expect.objectContaining({ renderHeaders: true, renderFooters: true }),
    );
    expect(w.text()).toContain('只读预览');
  });

  it('keeps version comparison and business comments available in the detail view', async () => {
    vi.mocked(snapshotsApi.list).mockResolvedValue({
      items: [row, { ...row, id: 'snapshot-2', version: 2, current: false }],
      currentVersion: 3,
    });
    const w = mountPanel();
    await flushPromises();
    await w
      .findAll('button')
      .find((button) => button.text() === '详情')!
      .trigger('click');
    await flushPromises();
    expect(snapshotsApi.detail).toHaveBeenCalledWith('binding-1', 'snapshot-1');
    expect(snapshotsApi.comments).toHaveBeenCalledWith('binding-1', 'snapshot-1');
    expect(w.text()).toContain('合同正文');
    expect(w.text()).toContain('请核对付款条款');
    const select = w.get('select');
    await select.setValue('snapshot-2');
    await w
      .findAll('button')
      .find((button) => button.text() === '比较正文')!
      .trigger('click');
    await flushPromises();
    expect(snapshotsApi.diff).toHaveBeenCalledWith('binding-1', 'snapshot-2', 'snapshot-1');
    expect(w.text()).toContain('新增条款');
  });

  it('restores a selected history version as a new CRM snapshot without changing the editor', async () => {
    const w = mountPanel();
    await flushPromises();
    await w
      .findAll('button')
      .find((button) => button.text() === '详情')!
      .trigger('click');
    await flushPromises();
    await w
      .findAll('button')
      .find((button) => button.text() === '恢复为新版本')!
      .trigger('click');
    await flushPromises();
    expect(window.confirm).toHaveBeenCalled();
    expect(snapshotsApi.restore).toHaveBeenCalledWith('binding-1', 'snapshot-1', 3);
    expect(snapshotsApi.list).toHaveBeenCalledTimes(2);
    expect(w.text()).toContain('已生成新的 CRM 正式版本');
  });

  it('shows the automatic-ingestion instruction when no formal version exists', async () => {
    vi.mocked(snapshotsApi.list).mockResolvedValue({ items: [], currentVersion: 0 });
    const w = mountPanel();
    await flushPromises();
    expect(w.text()).toContain('暂无正式入库版本');
    expect(w.text()).toContain('点击保存');
  });

  it('does not leave stale version data visible after a list failure', async () => {
    vi.mocked(snapshotsApi.list).mockRejectedValue(new Error('private server detail'));
    const w = mountPanel();
    await flushPromises();
    expect(w.text()).toContain('文档版本暂时无法加载');
    expect(w.text()).not.toContain('private server detail');
  });
});
