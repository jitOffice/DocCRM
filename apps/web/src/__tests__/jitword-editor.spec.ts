import { snapshotsApi } from '@/services/document-snapshots';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import JitwordEditorView from '@/views/documents/JitwordEditorView.vue';
import type { BusinessDocumentBinding, JitwordStatus } from '@/services/documents';
import { documentBindingsApi } from '@/services/documents';

const mocks = vi.hoisted(() => ({
  query: {} as Record<string, string>,
  beforeRouteLeave: null as null | (() => unknown),
}));
vi.mock('vue-router', () => ({
  onBeforeRouteLeave: (guard: () => unknown) => {
    mocks.beforeRouteLeave = guard;
  },
  useRoute: () => ({ query: mocks.query }),
  useRouter: () => ({ push: vi.fn(), resolve: () => ({ href: '' }) }),
}));
vi.mock('@/services/document-snapshots', async (original) => ({
  ...(await original<typeof import('@/services/document-snapshots')>()),
  snapshotsApi: { save: vi.fn(), status: vi.fn() },
}));
vi.mock('@/services/documents', () => ({
  documentBindingsApi: {
    status: vi.fn(),
    createFromLocalDocument: vi.fn(),
    createSession: vi.fn(),
    revokeSession: vi.fn(),
    getPermission: vi.fn(),
    startLocalDocumentImport: vi.fn(),
    failLocalDocumentImport: vi.fn(),
    completeLocalDocumentImport: vi.fn(),
  },
}));
const binding = { id: 'binding-1', docId: 'doc-1', name: '测试文档' } as BusinessDocumentBinding;
const status: JitwordStatus = {
  status: 'READY_FOR_LIVE_TEST',
  ticketIssuanceEnabled: true,
  liveIntegrationVerified: false,
  pending: [],
  missingEnvironmentVariables: [],
  tenantKey: 'tenant',
  providerKey: 'provider',
  editorUrl: 'https://inner.jitword.com/px-editor',
  apiBaseUrl: 'https://inner.jitword.com/api/v1',
  sdkUrl: 'https://inner.jitword.com/px-editor/iframe-sdk/v1/loader.js',
};
let handlers: Record<string, (p?: unknown) => void>;
let destroy: ReturnType<typeof vi.fn>;
let importMethod: ReturnType<typeof vi.fn>;
let getPermission: ReturnType<typeof vi.fn>;
let setReadonly: ReturnType<typeof vi.fn>;
let saveMethod: ReturnType<typeof vi.fn>;
let getContentMethod: ReturnType<typeof vi.fn>;
let config: Parameters<JitwordSdk['createEditor']>[0];
let wrapper: ReturnType<typeof mount> | undefined;
beforeEach(() => {
  vi.useFakeTimers();
  mocks.query = { localDocumentId: 'local-1', businessType: 'customer', name: '测试文档' };
  mocks.beforeRouteLeave = null;
  vi.mocked(documentBindingsApi.status).mockResolvedValue(status);
  vi.mocked(documentBindingsApi.startLocalDocumentImport).mockResolvedValue({
    importAttemptId: 'attempt-1',
  });
  vi.mocked(documentBindingsApi.failLocalDocumentImport).mockResolvedValue({ status: 'FAILED' });
  vi.mocked(documentBindingsApi.completeLocalDocumentImport).mockResolvedValue({
    sourceId: 'source-1',
    status: 'IMPORTED',
    importedAt: new Date().toISOString(),
  });
  handlers = {};
  destroy = vi.fn();
  importMethod = vi.fn().mockResolvedValue({ result: { applied: true } });
  getPermission = vi.fn().mockResolvedValue({ permission: 'EDIT', canView: true });
  setReadonly = vi.fn().mockResolvedValue(undefined);
  saveMethod = vi.fn().mockResolvedValue({ saved: true });
  getContentMethod = vi.fn().mockResolvedValue({
    json: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: '真实回读正文' }] }],
    },
  });
  vi.mocked(documentBindingsApi.getPermission)
    .mockReset()
    .mockResolvedValue({ canView: true, permission: 'EDIT' });
  vi.mocked(documentBindingsApi.createSession)
    .mockReset()
    .mockResolvedValue({ sessionId: 's1', ticket: 'ticket1', expiresIn: 60, permission: 'EDIT' });
  vi.mocked(documentBindingsApi.revokeSession)
    .mockReset()
    .mockResolvedValue({ sessionId: 's1', status: 'REVOKE_PENDING' });
  window.JitWord = {
    createEditor: vi.fn((c) => {
      config = c;
      return {
        on: (e: string, f: (payload?: unknown) => void) => {
          handlers[e] = f;
        },
        destroy,
        importDocx: importMethod,
        save: saveMethod,
        getPermission,
        setReadonly,
        getContent: getContentMethod,
      };
    }),
  };
});
afterEach(async () => {
  wrapper?.unmount();
  await flushPromises();
  wrapper = undefined;
  delete window.JitWord;
  delete window.__jitwordSdkPromise;
  vi.restoreAllMocks();
  vi.useRealTimers();
});
// Boot the standalone page; the backend resolution (createFromLocalDocument) is the source of truth.
async function open(
  result: Partial<{ importRequired: boolean; sourceId: string }> = {},
): Promise<ReturnType<typeof mount>> {
  vi.mocked(documentBindingsApi.createFromLocalDocument).mockResolvedValue({
    binding,
    source: {
      id: result.sourceId || 'source-1',
      localDocumentVersionId: 'local-doc-1',
      originalName: '测试文档.docx',
      importMode: 'NEW',
      status: 'PENDING',
      importRequired: result.importRequired ?? false,
    },
    importRequired: result.importRequired ?? false,
  });
  wrapper = mount(JitwordEditorView);
  await flushPromises();
  return wrapper;
}
describe('JitWord standalone editor recovery (SDK doubles, not live integration)', () => {
  it('passes a dedicated empty leaf element as the SDK container so Vue never anchors v-if inside it', async () => {
    // Regression guard: the vendor SDK rebuilds this DOM imperatively. If Vue also renders
    // v-if/v-for children inside it, toggling loading detaches the comment anchor and Vue
    // crashes with "Cannot read properties of null (reading 'insertBefore')" at patch time.
    await open();
    const container = config.container as HTMLElement;
    expect(container).toBeInstanceOf(HTMLElement);
    expect(container.className).toContain('jitword-page__canvas');
    expect(container.childElementCount).toBe(0);
    expect(container.querySelector('iframe')).toBeNull();
    // The loading overlay lives as a sibling, not inside the SDK-owned container.
    expect(container.parentElement?.querySelector('.jitword-page__loading')).not.toBeNull();
  });
  it('destroys expired sessions, clears edit permission and does not expose upstream codes', async () => {
    const w = await open();
    await config.auth.getEmbedTicket();
    handlers.ready();
    await flushPromises();
    expect(w.text()).toContain('可编辑');
    handlers['auth.sessionExpired']();
    await flushPromises();
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(documentBindingsApi.revokeSession).toHaveBeenCalledWith('binding-1', 's1');
    expect(w.text()).toContain('凭证已失效');
    expect(w.text()).not.toContain('可编辑');
  });
  it('sanitizes SDK errors and reconnects with a new instance and a fresh ticket request', async () => {
    const w = await open();
    await config.auth.getEmbedTicket();
    handlers.error({ code: 'SQL_SECRET', message: 'secret stack AxiosError' });
    await flushPromises();
    expect(w.text()).not.toMatch(/SQL_SECRET|secret stack|AxiosError/);
    await w.get('[data-testid="jitword-reconnect"]').trigger('click');
    await flushPromises();
    await config.auth.getEmbedTicket();
    expect(window.JitWord!.createEditor).toHaveBeenCalledTimes(2);
    expect(documentBindingsApi.createSession).toHaveBeenCalledTimes(2);
  });
  it('reclaims a ticket that arrives after the editor page unmounts', async () => {
    const w = await open();
    let resolve!: (v: Awaited<ReturnType<typeof documentBindingsApi.createSession>>) => void;
    vi.mocked(documentBindingsApi.createSession).mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const pending = config.auth.getEmbedTicket();
    const rejected = expect(pending).rejects.toThrow('文档访问授权失败');
    w.unmount();
    resolve({ sessionId: 'late', ticket: 'late-ticket', expiresIn: 60, permission: 'EDIT' });
    await rejected;
    await flushPromises();
    expect(documentBindingsApi.revokeSession).toHaveBeenCalledWith('binding-1', 'late');
  });
  it('does not start automatic ingestion from a saved signal before the editor is ready', async () => {
    const w = await open();
    handlers.saveStateChanged({ saveStatus: 'saved' });
    await flushPromises();
    expect(snapshotsApi.save).not.toHaveBeenCalled();
    expect(w.text()).toContain('等待文档连接完成后核验保存状态');
    await vi.advanceTimersByTimeAsync(30000);
    await flushPromises();
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(w.text()).toContain('加载超时');
  });
  it('uses initial CRM readonly before creating the native iframe and ignores pre-handshake permission events', async () => {
    vi.mocked(documentBindingsApi.getPermission).mockResolvedValue({
      canView: true,
      permission: 'READ',
    });
    await open();
    expect(config.ui.readonly).toBe(true);
    handlers.permissionChanged({ canEdit: true, hostReadonly: false });
    await flushPromises();
    expect(getPermission).not.toHaveBeenCalled();
    expect(destroy).not.toHaveBeenCalled();
    expect(wrapper!.text()).not.toContain('文档权限已变化');
  });
  it('does not offer import for a read-only user', async () => {
    vi.mocked(documentBindingsApi.getPermission).mockResolvedValue({
      canView: true,
      permission: 'READ',
    });
    vi.mocked(documentBindingsApi.createSession).mockResolvedValue({
      sessionId: 'viewer',
      ticket: 'viewer-ticket',
      expiresIn: 60,
      permission: 'READ',
    });
    const w = await open();
    await config.auth.getEmbedTicket();
    handlers.ready();
    await flushPromises();
    expect(w.find('input[type="file"]').exists()).toBe(false);
    expect(w.text()).toContain('只读查看');
    expect(importMethod).not.toHaveBeenCalled();
  });
  it('blocks a reader whose attachment first sync is not complete without creating an editor', async () => {
    vi.mocked(documentBindingsApi.getPermission).mockResolvedValue({
      canView: true,
      permission: 'READ',
    });
    const w = await open({ importRequired: true });
    await flushPromises();
    expect(w.text()).toContain('文档正在同步，请有编辑权限的用户完成首次同步后再试。');
    expect(window.JitWord!.createEditor).not.toHaveBeenCalled();
    expect(importMethod).not.toHaveBeenCalled();
  });
  it('rechecks both CRM and JitWord permissions without closing an editor that remains editable', async () => {
    const w = await open();
    await config.auth.getEmbedTicket();
    handlers.ready();
    handlers['permissionChanged']({ permission: 'READ' });
    await flushPromises();

    expect(documentBindingsApi.getPermission).toHaveBeenCalledWith('binding-1');
    expect(getPermission).toHaveBeenCalledTimes(1);
    expect(setReadonly).not.toHaveBeenCalled();
    expect(destroy).not.toHaveBeenCalled();
    expect(documentBindingsApi.revokeSession).not.toHaveBeenCalled();
    expect(w.text()).toContain('可编辑');
    expect(w.text()).toContain('权限已确认');
  });

  it('keeps the editor open in read-only mode when either permission source removes edit access', async () => {
    getPermission.mockResolvedValue({ permission: 'READ', canView: true });
    const w = await open();
    await config.auth.getEmbedTicket();
    handlers.ready();
    handlers['permissionChanged']();
    await flushPromises();

    expect(setReadonly).not.toHaveBeenCalled();
    expect(destroy).not.toHaveBeenCalled();
    expect(documentBindingsApi.revokeSession).not.toHaveBeenCalled();
    expect(w.text()).toContain('只读查看');
    expect(w.text()).toContain('权限已更新');
  });

  it('closes the editor only when CRM confirms that the current user lost read access', async () => {
    const w = await open();
    await config.auth.getEmbedTicket();
    vi.mocked(documentBindingsApi.getPermission).mockRejectedValue({ response: { status: 403 } });
    handlers.ready();
    handlers['permissionChanged']();
    await flushPromises();

    expect(destroy).toHaveBeenCalledTimes(1);
    expect(documentBindingsApi.revokeSession).toHaveBeenCalledWith('binding-1', 's1');
    expect(w.text()).toContain('文档权限暂时无法核验');
  });
  it('understands scope-based provider permissions without forcing its own readonly state', async () => {
    getPermission.mockResolvedValue({
      result: { scopes: ['document:read', 'document:edit', 'comment:write'] },
    });
    const w = await open();
    await config.auth.getEmbedTicket();
    handlers.ready();
    handlers.permissionChanged({ scopes: ['document:read', 'document:edit'] });
    await flushPromises();
    expect(w.text()).toContain('可编辑');
    expect(setReadonly).not.toHaveBeenCalled();
    expect(destroy).not.toHaveBeenCalled();
  });
  it('closes an EDIT session when CRM update access is revoked instead of relying on a UI toggle', async () => {
    const w = await open();
    await config.auth.getEmbedTicket();
    handlers.ready();
    vi.mocked(documentBindingsApi.getPermission).mockResolvedValue({
      canView: true,
      permission: 'READ',
    });
    handlers.permissionChanged();
    await flushPromises();
    expect(destroy).toHaveBeenCalled();
    expect(w.text()).toContain('文档权限已变化');
  });
  it('shows a Chinese save failure without treating it as successful persistence', async () => {
    const w = await open();
    handlers.saveStateChanged({ saveStatus: 'error', message: 'upstream-secret' });
    await flushPromises();
    expect(w.text()).toContain('保存异常，请保留内容并检查网络');
    expect(w.text()).not.toContain('upstream-secret');
    expect(w.text()).not.toContain('已保存');
  });
});

describe('DocCRM explicit save-to-library action (offline SDK)', () => {
  it('adds a separate DocCRM save button and confirms the CRM version after the editor save', async () => {
    vi.mocked(snapshotsApi.save).mockResolvedValue({
      id: 'manual-req',
      seq: 1,
      status: 'PENDING',
      version: null,
      attempts: 0,
    });
    vi.mocked(snapshotsApi.status).mockResolvedValue({
      id: 'manual-req',
      seq: 1,
      status: 'PERSISTED',
      version: 4,
      attempts: 1,
    });

    const w = await open();
    const saveButton = w.get('[data-testid="crm-save-to-library"]');
    expect(saveButton.attributes('disabled')).toBeDefined();

    await config.auth.getEmbedTicket();
    handlers.ready();
    await flushPromises();
    expect(w.get('[data-testid="crm-save-to-library"]').attributes('disabled')).toBeUndefined();

    // The SDK save() Promise resolves from the iframe's document.save response;
    // CRM must not depend on a separate saveStateChanged event arriving first.
    saveMethod.mockResolvedValue({ saved: true });
    await w.get('[data-testid="crm-save-to-library"]').trigger('click');
    await flushPromises();

    expect(saveMethod).toHaveBeenCalledTimes(1);
    expect(getContentMethod.mock.calls[0]).toEqual([]);
    expect(snapshotsApi.save).toHaveBeenCalledWith(
      'binding-1',
      '真实回读正文',
      expect.any(String),
      JSON.stringify({
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: '真实回读正文' }] }],
      }),
    );
    expect(snapshotsApi.status).toHaveBeenCalledWith('binding-1', 'manual-req');
    expect(w.text()).toContain('CRM 已核验正文并正式入库为版本 4');
  });

  it('creates only one CRM version when the JitWord saved event arrives before the save Promise resolves', async () => {
    vi.mocked(snapshotsApi.save).mockResolvedValue({
      id: 'manual-event-req',
      seq: 1,
      status: 'PENDING',
      version: null,
      attempts: 0,
    });
    vi.mocked(snapshotsApi.status).mockResolvedValue({
      id: 'manual-event-req',
      seq: 1,
      status: 'PERSISTED',
      version: 5,
      attempts: 1,
    });

    const w = await open();
    await config.auth.getEmbedTicket();
    handlers.ready();
    await flushPromises();
    handlers.contentChanged();
    saveMethod.mockImplementation(async () => {
      handlers.saveStateChanged({ saveStatus: 'saved' });
      return { saved: true };
    });

    await w.get('[data-testid="crm-save-to-library"]').trigger('click');
    await flushPromises();

    expect(saveMethod).toHaveBeenCalledTimes(1);
    expect(snapshotsApi.save).toHaveBeenCalledTimes(1);
    expect(w.text()).toContain('CRM 已核验正文并正式入库为版本 5');
  });

  it('does not create a CRM version when the explicit JitWord save fails', async () => {
    const w = await open();
    await config.auth.getEmbedTicket();
    handlers.ready();
    await flushPromises();
    saveMethod.mockRejectedValue(new Error('private SDK failure'));

    await w.get('[data-testid="crm-save-to-library"]').trigger('click');
    await flushPromises();

    expect(saveMethod).toHaveBeenCalledTimes(1);
    expect(snapshotsApi.save).not.toHaveBeenCalled();
    expect(w.text()).toContain('在线文档保存失败，CRM 未执行正式入库');
    expect(w.text()).not.toContain('private SDK failure');
  });
});

describe('JitWord leave protection and native save events (offline SDK)', () => {
  it('saves and persists edited content before allowing the user to return to the customer page', async () => {
    vi.mocked(snapshotsApi.save).mockResolvedValue({
      id: 'leave-req',
      seq: 1,
      status: 'PENDING',
      version: null,
      attempts: 0,
    });
    vi.mocked(snapshotsApi.status).mockResolvedValue({
      id: 'leave-req',
      seq: 1,
      status: 'PERSISTED',
      version: 7,
      attempts: 1,
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.spyOn(window, 'alert').mockImplementation(() => undefined);

    const w = await open();
    await config.auth.getEmbedTicket();
    handlers.ready();
    await flushPromises();
    handlers.contentChanged();
    await flushPromises();

    expect(mocks.beforeRouteLeave).not.toBeNull();
    await expect(mocks.beforeRouteLeave!()).resolves.toBe(true);
    expect(window.confirm).toHaveBeenCalledWith(
      '当前文档有尚未入库的修改，是否先保存并入库后再离开？',
    );
    expect(saveMethod).toHaveBeenCalledTimes(1);
    expect(snapshotsApi.save).toHaveBeenCalledTimes(1);
    expect(w.text()).toContain('CRM 已核验正文并正式入库为版本 7');
  });
  it('does not create a CRM version for an initial saved signal without content changes', async () => {
    const w = await open();
    await config.auth.getEmbedTicket();
    handlers.ready();
    handlers.saveStateChanged({ saveStatus: 'saved' });
    await flushPromises();

    expect(snapshotsApi.save).not.toHaveBeenCalled();
    expect(w.text()).toContain('当前正文已与正式版本同步');
  });

  it('automatically creates a CRM version after JitWord saves changed content for an EDIT user', async () => {
    vi.mocked(snapshotsApi.save).mockResolvedValue({
      id: 'auto-req',
      seq: 1,
      status: 'PENDING',
      version: null,
      attempts: 0,
    });
    vi.mocked(snapshotsApi.status).mockResolvedValue({
      id: 'auto-req',
      seq: 1,
      status: 'PERSISTED',
      version: 6,
      attempts: 1,
    });

    const w = await open();
    await config.auth.getEmbedTicket();
    handlers.ready();
    await flushPromises();
    expect(w.text()).toContain('可编辑');

    handlers.contentChanged();
    handlers.saveStateChanged({ saveStatus: 'saved' });
    await flushPromises();

    expect(snapshotsApi.save).toHaveBeenCalledTimes(1);
    expect(snapshotsApi.save).toHaveBeenCalledWith(
      'binding-1',
      '真实回读正文',
      expect.any(String),
      JSON.stringify({
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: '真实回读正文' }] }],
      }),
    );
    expect(snapshotsApi.status).toHaveBeenCalledWith('binding-1', 'auto-req');
    expect(w.text()).toContain('CRM 已核验正文并正式入库为版本 6');
  });

  it('does not create a CRM version when the editor reports a native save failure', async () => {
    const w = await open();
    await config.auth.getEmbedTicket();
    handlers.ready();
    handlers.saveStateChanged({ saveStatus: 'error', message: 'upstream-secret' });
    await flushPromises();
    expect(snapshotsApi.save).not.toHaveBeenCalled();
    expect(w.text()).toContain('在线文档保存失败，请检查网络后重试');
    expect(w.text()).not.toContain('upstream-secret');
  });

  it('shows a safe message when the explicit CRM snapshot request fails', async () => {
    vi.mocked(snapshotsApi.save).mockRejectedValue(Error('Axios private details'));
    const w = await open();
    await config.auth.getEmbedTicket();
    handlers.ready();
    await flushPromises();
    expect(w.get('[data-testid="crm-save-to-library"]').attributes('disabled')).toBeUndefined();
    await w.get('[data-testid="crm-save-to-library"]').trigger('click');
    await flushPromises();

    expect(snapshotsApi.save).toHaveBeenCalledTimes(1);
    expect(w.text()).toContain('提交 CRM 正式版本失败，CRM 尚未入库');
    expect(w.text()).not.toContain('Axios');
  });
});
