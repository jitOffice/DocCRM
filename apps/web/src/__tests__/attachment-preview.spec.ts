import AttachmentPreviewDialog from '@/components/crm/AttachmentPreviewDialog.vue';
import { ApiError } from '@/services/http';
import TDesign from 'tdesign-vue-next';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { ensurePreviewSdk, previewErrorMessage } from '@/utils/preview-sdk';
import LocalDocumentsPanel from '@/components/crm/LocalDocumentsPanel.vue';
import { localDocumentsApi, type LocalDocument } from '@/services/local-documents';
// Unit tests below check UI wiring/errors only; successful rendering is proved by live browser tests.
vi.mock('@/services/local-documents', () => ({
  localDocumentsApi: {
    list: vi.fn(),
    download: vi.fn(),
    previewAuthorization: vi.fn(),
    previewFile: vi.fn(),
  },
}));
const row = {
  id: 'precise-version-1',
  businessType: 'customer',
  businessId: 'c1',
  version: 1,
  name: '历史附件',
  originalName: 'old.docx',
  format: 'docx',
  byteSize: 123,
  category: 'OTHER',
  status: 'READY',
  createdAt: '2026-11-20',
  updatedAt: '2026-11-20',
} as LocalDocument;
afterEach(() => vi.clearAllMocks());
describe('Preview UI and loader regression', () => {
  it('uses a true viewport-filling dialog and keeps the SDK host in the remaining space', async () => {
    const wrapper = mount(AttachmentPreviewDialog, {
      props: { document: row },
      global: {
        stubs: {
          't-dialog': {
            props: ['mode', 'dialogStyle', 'dialogClassName'],
            template:
              '<div class="dialog-layout-test" :data-mode="mode" :data-dialog-class="dialogClassName" :data-display="dialogStyle?.display"><slot /></div>',
          },
          't-loading': true,
          't-button': { template: '<button><slot /></button>' },
          't-alert': { template: '<div><slot /></div>' },
        },
      },
    });

    const dialog = wrapper.find('.dialog-layout-test');
    expect(dialog.attributes('data-mode')).toBe('full-screen');
    expect(dialog.attributes('data-dialog-class')).toBe('attachment-preview-dialog');
    expect(dialog.attributes('data-display')).toBe('flex');
    expect(wrapper.find('.attachment-preview').exists()).toBe(true);
    expect(wrapper.find('.attachment-preview__host').exists()).toBe(true);
    wrapper.unmount();
  });

  it('shows preview before the unchanged download action and passes the exact version', async () => {
    vi.mocked(localDocumentsApi.list).mockResolvedValue({
      items: [row],
      total: 1,
      page: 1,
      pageSize: 10,
    });
    const wrapper = mount(LocalDocumentsPanel, {
      props: { businessType: 'customer', businessId: 'c1', canManage: false },
      global: {
        plugins: [TDesign],
        stubs: {
          TTable: {
            props: ['data'],
            template: '<div><slot name="actions" :row="data[0]" v-if="data.length"/></div>',
          },
          TButton: { template: '<button><slot name="icon"/><slot/></button>' },
          AttachmentPreviewDialog: {
            props: ['document'],
            template: '<aside class="preview">{{document.id}}:{{document.version}}</aside>',
          },
        },
      },
    });
    await flushPromises();
    const actions = wrapper.find('.crm-table-wrap').findAll('button');
    expect(actions.map((b) => b.text())).toEqual(['预览', '下载原始附件']);
    await actions[0].trigger('click');
    expect(wrapper.find('.preview').text()).toContain('precise-version-1:1');
    await actions[1].trigger('click');
    expect(localDocumentsApi.download).toHaveBeenCalledWith(row);
    await wrapper.setProps({ businessId: 'c2' });
    expect(wrapper.find('.preview').exists()).toBe(false);
    wrapper.unmount();
  });
  it('sanitizes unknown SDK errors and translates known format errors', () => {
    expect(
      previewErrorMessage({ code: 'unknown', title: 'SQL stack secret', detail: 'D:/private' }),
    ).not.toMatch(/SQL|private/);
    expect(previewErrorMessage({ code: 'legacy-doc' })).toContain('旧版');
  });
  it('rejects arbitrary SDK URLs', async () => {
    await expect(ensurePreviewSdk('https://untrusted.invalid/sdk.js')).rejects.toThrow('地址无效');
  });
  it('removes a failed SDK script and allows a real subsequent retry', async () => {
    const first = ensurePreviewSdk();
    const rejected = expect(first).rejects.toThrow('加载失败');
    document
      .querySelector<HTMLScriptElement>('script[data-jitword-preview]')!
      .dispatchEvent(new Event('error'));
    await rejected;
    await flushPromises();
    expect(document.querySelector('script[data-jitword-preview]')).toBeNull();
    const second = ensurePreviewSdk();
    const rejectedAgain = expect(second).rejects.toThrow('加载失败');
    document
      .querySelector<HTMLScriptElement>('script[data-jitword-preview]')!
      .dispatchEvent(new Event('error'));
    await rejectedAgain;
  });
});

describe('Preview failures and cleanup (unit error injection only)', () => {
  const dialog = () =>
    mount(AttachmentPreviewDialog, {
      props: { document: row },
      global: {
        stubs: {
          TDialog: { template: '<div><slot/></div>' },
          TButton: { template: '<button><slot/></button>' },
          TLoading: true,
          TAlert: { props: ['message'], template: '<p>{{message}}</p>' },
        },
      },
    });
  it.each([
    [401, '登录状态已失效'],
    [403, '没有查看'],
    [404, '文件不存在'],
    [410, '预览凭证已过期'],
    [409, '信息已变化'],
    [415, '格式不支持'],
    [0, '网络连接异常'],
    [500, '预览加载失败'],
  ])('shows safe Chinese feedback for HTTP %s', async (status, message) => {
    vi.mocked(localDocumentsApi.previewAuthorization).mockRejectedValue(
      new ApiError('SQL stack D:/private', 50000, status as number),
    );
    const wrapper = dialog();
    await flushPromises();
    expect(wrapper.text()).toContain(message);
    expect(wrapper.text()).not.toMatch(/SQL|private|stack/);
    expect(wrapper.text()).not.toContain('文档加载成功');
    wrapper.unmount();
  });
  it('reports SDK initialization failure without inventing a successful preview', async () => {
    vi.mocked(localDocumentsApi.previewAuthorization).mockResolvedValue({
      token: 'unit-failure-only',
      expiresAt: '2026-11-20',
      sdkUrl: 'https://invalid.test',
      document: {
        id: row.id,
        name: row.name,
        originalName: row.originalName,
        version: 1,
        byteSize: 10,
        extension: 'docx',
        delivery: 'sdk',
        mimeType: 'application/octet-stream',
      },
    });
    vi.mocked(localDocumentsApi.previewFile).mockResolvedValue(new Blob(['unit error test']));
    const wrapper = dialog();
    await flushPromises();
    expect(wrapper.text()).toContain('预览加载失败');
    expect(wrapper.text()).not.toContain('文档加载成功');
    wrapper.unmount();
  });
  it('cancels a pending authorized request when closed', async () => {
    let signal: AbortSignal | undefined;
    vi.mocked(localDocumentsApi.previewAuthorization).mockImplementation((_row, value) => {
      signal = value;
      return new Promise(() => {});
    });
    const wrapper = dialog();
    await flushPromises();
    expect(wrapper.text()).toContain('正在验证查看权限');
    wrapper.unmount();
    expect(signal?.aborted).toBe(true);
  });
});
