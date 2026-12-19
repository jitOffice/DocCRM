import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import TDesign from 'tdesign-vue-next';
import DocumentBindingsPanel from '@/components/crm/DocumentBindingsPanel.vue';
import LocalDocumentsPanel from '@/components/crm/LocalDocumentsPanel.vue';
import {
  documentBindingsApi,
  type BusinessDocumentBinding,
  type OnlineDocumentRow,
} from '@/services/documents';

vi.mock('@/services/documents', async (original) => ({
  ...(await original<typeof import('@/services/documents')>()),
  documentBindingsApi: { workspace: vi.fn(), status: vi.fn(), createFromLocalDocument: vi.fn() },
}));
// The panel navigates to the editor page in the CURRENT window/tab via vue-router; capture the push.
const push = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
const routeQuery = vi.hoisted(() => ({}) as Record<string, unknown>);
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: routeQuery }),
  useRouter: () => ({ push, replace, currentRoute: { value: { query: routeQuery } } }),
}));

const binding = {
  id: 'binding-1',
  docId: 'doc-stable',
  name: '需求.docx',
} as BusinessDocumentBinding;
const row = {
  id: 'local-1',
  originalName: '需求.docx',
  name: '需求',
  version: 1,
  format: 'docx',
  status: 'READY',
  onlineState: 'READY',
  permission: 'EDIT',
  binding,
  source: null,
} as OnlineDocumentRow;

let wrappers: ReturnType<typeof mount>[] = [];

function mountPanel() {
  const wrapper = mount(DocumentBindingsPanel, {
    props: {
      businessType: 'customer',
      businessId: '4eab6b41-6c50-46ac-83e3-d6c79facd55c',
      canManage: true,
    },
    global: {
      plugins: [TDesign],
      stubs: { LocalDocumentsPanel: true, DocumentVersionsPanel: true },
    },
  });
  wrappers.push(wrapper);
  return wrapper;
}
const button = (w: ReturnType<typeof mount>) =>
  w.findAll('button').find((b) => b.text() === '协同编辑')!;
// Return the query object from the most recent router.push call.
const lastPush = () =>
  push.mock.calls[push.mock.calls.length - 1][0] as {
    name: string;
    query: Record<string, string>;
  };

beforeEach(() => {
  vi.clearAllMocks();
  push.mockResolvedValue(undefined);
  replace.mockResolvedValue(undefined);
  Object.keys(routeQuery).forEach((key) => delete routeQuery[key]);
  sessionStorage.clear();
  vi.mocked(documentBindingsApi.workspace).mockResolvedValue({ items: [row], total: 1 });
  vi.mocked(documentBindingsApi.status).mockResolvedValue({
    status: 'READY_FOR_LIVE_TEST',
    ticketIssuanceEnabled: true,
    liveIntegrationVerified: false,
    missingEnvironmentVariables: [],
    pending: [],
  });
  vi.mocked(documentBindingsApi.createFromLocalDocument).mockResolvedValue({
    binding,
    source: {} as never,
    importRequired: false,
  });
});
afterEach(() => {
  wrappers.forEach((w) => w.unmount());
  wrappers = [];
});

describe('attachment selector navigates the current window to the standalone editor page', () => {
  it('preserves the local attachment panel and opens the editor in the same window', async () => {
    const w = mountPanel();
    await flushPromises();
    expect(w.findComponent(LocalDocumentsPanel).exists()).toBe(true);
    expect(w.text()).toContain('在线编辑与文档版本');
    expect(w.findAll('button').filter((b) => b.text() === '协同编辑')).toHaveLength(1);
    expect(w.text()).not.toMatch(
      /协同文档记录|绑定已有|新建协同文档|已关联文档|正文历史|查看原始附件/,
    );
    await button(w).trigger('click');
    await flushPromises();
    expect(documentBindingsApi.createFromLocalDocument).toHaveBeenCalledWith(
      {
        localDocumentId: row.id,
        mode: 'NEW',
      },
      { signal: expect.any(AbortSignal) },
    );
    // Same-window navigation (no window.open popup).
    expect(replace).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledTimes(1);
    expect(lastPush().name).toBe('jitword-editor');
    expect(lastPush().query.localDocumentId).toBe('local-1');
    expect(lastPush().query.documentAttachmentId).toBeUndefined();
    expect(
      sessionStorage.getItem(
        'doccrm:document-selection:customer:4eab6b41-6c50-46ac-83e3-d6c79facd55c',
      ),
    ).toBe('local-1');
    expect(w.text()).not.toContain('浏览器拦截了新窗口');
  });

  it('opens the same editor page for a reader and never mounts an HTML preview', async () => {
    vi.mocked(documentBindingsApi.workspace).mockResolvedValue({
      items: [{ ...row, permission: 'READ' }],
      total: 1,
    });
    const w = mountPanel();
    await w.setProps({ canManage: false });
    await flushPromises();
    await button(w).trigger('click');
    await flushPromises();
    expect(replace).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledTimes(1);
    expect(lastPush().name).toBe('jitword-editor');
    expect(w.find('.local-docx-preview').exists()).toBe(false);
  });

  it('selects three actual attachments by ID and passes the exact attachment id on reopen', async () => {
    const data = ['需求.docx', '供应商.docx', '协议.doc'].map((name, i) => ({
      ...row,
      id: 'local-' + i,
      originalName: name,
      format: i === 2 ? 'doc' : 'docx',
      binding: { ...binding, id: 'binding-' + i, docId: 'doc-' + i },
    }));
    vi.mocked(documentBindingsApi.workspace).mockResolvedValue({ items: data, total: 3 });
    vi.mocked(documentBindingsApi.createFromLocalDocument).mockImplementation(async (body) => ({
      binding: data.find((r) => r.id === body.localDocumentId)!.binding,
      source: {} as never,
      importRequired: false,
    }));
    const w = mountPanel();
    await flushPromises();
    const select = w.findComponent({ name: 'TSelect' });
    expect(select.props('options')).toHaveLength(3);
    for (const i of [0, 1, 2, 0]) {
      select.vm.$emit('update:modelValue', data[i].id);
      await flushPromises();
      await button(w).trigger('click');
      await flushPromises();
      expect(lastPush().query.localDocumentId).toBe('local-' + i);
    }
  });

  it('restores the exact attachment selection when returning from the editor', async () => {
    const data = [
      { ...row, id: 'local-1', binding: { ...binding, id: 'binding-1' } },
      {
        ...row,
        id: 'local-2',
        originalName: '供应商协议.docx',
        binding: { ...binding, id: 'binding-2' },
      },
    ];
    vi.mocked(documentBindingsApi.workspace).mockResolvedValue({ items: data, total: 2 });
    sessionStorage.setItem(
      'doccrm:document-selection:customer:4eab6b41-6c50-46ac-83e3-d6c79facd55c',
      'local-2',
    );
    const w = mountPanel();
    await flushPromises();
    expect(w.findComponent({ name: 'TSelect' }).props('modelValue')).toBe('local-2');
    expect(
      sessionStorage.getItem(
        'doccrm:document-selection:customer:4eab6b41-6c50-46ac-83e3-d6c79facd55c',
      ),
    ).toBeNull();
    expect(w.text()).toContain('在线编辑与文档版本');
  });
  it('removes the legacy attachment query without dropping other customer filters', async () => {
    routeQuery.documentAttachmentId = 'local-1';
    routeQuery.recordId = '4eab6b41-6c50-46ac-83e3-d6c79facd55c';
    const w = mountPanel();
    await flushPromises();

    expect(w.findComponent({ name: 'TSelect' }).props('modelValue')).toBe('local-1');
    expect(replace).toHaveBeenCalledWith({
      query: { recordId: '4eab6b41-6c50-46ac-83e3-d6c79facd55c' },
    });
  });

  it('does not include standalone documents in a customer attachment selector', async () => {
    vi.mocked(documentBindingsApi.workspace).mockResolvedValue({
      items: [row, { ...row, id: 'legacy', isAttachment: false }],
      total: 2,
    });
    const w = mountPanel();
    await flushPromises();
    expect(w.findComponent({ name: 'TSelect' }).props('options')).toHaveLength(1);
  });

  it('does not navigate when the local attachment is not READY', async () => {
    vi.mocked(documentBindingsApi.workspace).mockResolvedValue({
      items: [{ ...row, status: 'PROCESSING' }],
      total: 1,
    });
    const w = mountPanel();
    await flushPromises();
    await button(w).trigger('click');
    await flushPromises();
    expect(push).not.toHaveBeenCalled();
    expect(w.text()).toContain('文档正在准备中');
  });

  it('preserves the useful Chinese error and does not navigate on request failure', async () => {
    vi.mocked(documentBindingsApi.createFromLocalDocument).mockRejectedValue(
      new Error('当前文档暂时无法打开，请稍后重试。'),
    );
    const w = mountPanel();
    await flushPromises();
    await button(w).trigger('click');
    await flushPromises();
    expect(w.text()).toContain('当前文档暂时无法打开');
    expect(push).not.toHaveBeenCalled();
  });

  it('does not navigate for a reader when first sync is still required', async () => {
    vi.mocked(documentBindingsApi.workspace).mockResolvedValue({
      items: [{ ...row, permission: 'READ' }],
      total: 1,
    });
    vi.mocked(documentBindingsApi.createFromLocalDocument).mockResolvedValue({
      binding,
      source: { id: 'src-1', importRequired: true } as never,
      importRequired: true,
    });
    const w = mountPanel();
    await flushPromises();
    await button(w).trigger('click');
    await flushPromises();
    expect(push).not.toHaveBeenCalled();
    expect(w.text()).toContain('文档正在同步');
  });

  it('does not navigate after changing customers during an API request', async () => {
    let finish!: (
      value: Awaited<ReturnType<typeof documentBindingsApi.createFromLocalDocument>>,
    ) => void;
    vi.mocked(documentBindingsApi.createFromLocalDocument).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const w = mountPanel();
    await flushPromises();
    await button(w).trigger('click');
    await w.setProps({ businessId: '22222222-2222-4222-8222-222222222222' });
    finish({ binding, source: {} as never, importRequired: false });
    await flushPromises();
    // The stale generation must not trigger a navigation for the previous customer.
    expect(push).not.toHaveBeenCalled();
  });
});

describe('document workspace request lifetime', () => {
  it('clears data for type-only and ID-only changes and aborts the previous load', async () => {
    const w = mountPanel();
    await flushPromises();
    const first = vi.mocked(documentBindingsApi.workspace).mock.calls[0][2]!.signal!;
    vi.mocked(documentBindingsApi.workspace).mockReturnValue(new Promise(() => {}));
    await w.setProps({ businessType: 'lead' });
    expect(first.aborted).toBe(true);
    expect(w.findComponent({ name: 'TSelect' }).props('options')).toEqual([]);
    const second = vi.mocked(documentBindingsApi.workspace).mock.calls.at(-1)![2]!.signal!;
    await w.setProps({ businessId: '22222222-2222-4222-8222-222222222222' });
    expect(second.aborted).toBe(true);
  });
  it('ignores an old workspace response even if the transport does not honor abort', async () => {
    let finish!: (value: { items: OnlineDocumentRow[]; total: number }) => void;
    vi.mocked(documentBindingsApi.workspace).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const w = mountPanel();
    vi.mocked(documentBindingsApi.workspace).mockResolvedValue({
      items: [{ ...row, id: 'new-file', originalName: '当前商机.docx' }],
      total: 1,
    });
    await w.setProps({
      businessType: 'opportunity',
      businessId: '22222222-2222-4222-8222-222222222222',
    });
    await flushPromises();
    finish({ items: [row], total: 1 });
    await flushPromises();
    expect(w.findComponent({ name: 'TSelect' }).props('options')).toEqual([
      { value: 'new-file', label: '当前商机.docx' },
    ]);
  });
  it('stops polling and aborts work on unmount', async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(documentBindingsApi.workspace).mockResolvedValue({
        items: [{ ...row, status: 'PROCESSING' }],
        total: 1,
      });
      const w = mountPanel();
      await flushPromises();
      const signal = vi.mocked(documentBindingsApi.workspace).mock.calls.at(-1)![2]!.signal!;
      w.unmount();
      wrappers = wrappers.filter((x) => x !== w);
      const calls = vi.mocked(documentBindingsApi.workspace).mock.calls.length;
      await vi.advanceTimersByTimeAsync(10000);
      expect(signal.aborted).toBe(true);
      expect(documentBindingsApi.workspace).toHaveBeenCalledTimes(calls);
    } finally {
      vi.useRealTimers();
    }
  });
  it.each(['', ' ', 'invalid-id'])(
    'does not request invalid business ID %j',
    async (businessId) => {
      const w = mountPanel();
      await flushPromises();
      vi.clearAllMocks();
      await w.setProps({ businessId });
      expect(documentBindingsApi.workspace).not.toHaveBeenCalled();
      expect(documentBindingsApi.status).not.toHaveBeenCalled();
      expect(w.findComponent(LocalDocumentsPanel).exists()).toBe(false);
    },
  );
  it('keeps the current permission rejection visible locally', async () => {
    vi.mocked(documentBindingsApi.workspace).mockRejectedValue(
      new Error('业务记录不存在或无权查看'),
    );
    const w = mountPanel();
    await flushPromises();
    expect(w.text()).toContain('业务记录不存在或无权查看');
  });
});
