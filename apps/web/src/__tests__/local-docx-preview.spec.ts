import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import LocalDocxPreviewDialog from '@/components/crm/LocalDocxPreviewDialog.vue';
import { localDocumentsApi } from '@/services/local-documents';
import { renderAsync } from 'docx-preview';

vi.mock('@/services/local-documents', () => ({
  localDocumentsApi: { file: vi.fn() },
}));
vi.mock('docx-preview', () => ({
  renderAsync: vi.fn().mockResolvedValue(undefined),
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe('original DOCX read-only preview', () => {
  it('loads the authorized original attachment and renders its pages', async () => {
    const file = new Blob(['docx-content']);
    vi.mocked(localDocumentsApi.file).mockResolvedValue(file);
    const wrapper = mount(LocalDocxPreviewDialog, {
      props: {
        visible: true,
        documentId: 'local-doc-1',
        documentName: '客户访谈纪要',
        version: 2,
      },
      global: {
        stubs: {
          't-dialog': { template: '<div><slot /></div>' },
          't-alert': { props: ['message'], template: '<p>{{ message }}</p>' },
          't-loading': true,
        },
      },
    });
    await flushPromises();

    expect(localDocumentsApi.file).toHaveBeenCalledWith('local-doc-1');
    expect(renderAsync).toHaveBeenCalledTimes(1);
    const [source, body, styles, options] = vi.mocked(renderAsync).mock.calls[0];
    expect(source).toBe(file);
    expect(body).toBeInstanceOf(HTMLDivElement);
    expect(styles).toBeInstanceOf(HTMLDivElement);
    expect(options).toEqual(
      expect.objectContaining({
        renderHeaders: true,
        renderFooters: true,
        renderComments: false,
        renderChanges: false,
        renderAltChunks: false,
      }),
    );
    expect(wrapper.text()).toContain('原始附件');
    expect(wrapper.text()).toContain('只读预览');
    wrapper.unmount();
  });

  it('shows a user-friendly message when the original file cannot be loaded', async () => {
    vi.mocked(localDocumentsApi.file).mockRejectedValue(new Error('private API details'));
    const wrapper = mount(LocalDocxPreviewDialog, {
      props: {
        visible: true,
        documentId: 'local-doc-2',
        documentName: '合同草稿',
        version: 1,
      },
      global: {
        stubs: {
          't-dialog': { template: '<div><slot /></div>' },
          't-alert': { props: ['message'], template: '<p>{{ message }}</p>' },
          't-loading': true,
        },
      },
    });
    await flushPromises();

    expect(wrapper.text()).toContain('原始文档暂时无法预览');
    expect(wrapper.text()).not.toContain('private API details');
    wrapper.unmount();
  });
});
