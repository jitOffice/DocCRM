import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import TDesign, { Upload } from 'tdesign-vue-next';
import LocalDocumentsPanel from '@/components/crm/LocalDocumentsPanel.vue';
import { localDocumentsApi, type LocalDocument } from '@/services/local-documents';

vi.mock('@/services/local-documents', () => ({
  localDocumentsApi: {
    list: vi.fn(),
    search: vi.fn(),
    upload: vi.fn(),
    update: vi.fn(),
    retry: vi.fn(),
    remove: vi.fn(),
    chunks: vi.fn(),
    download: vi.fn(),
  },
}));
const row: LocalDocument = {
  id: 'document-1',
  name: '客户访谈',
  category: 'MEETING_NOTES',
  businessType: 'customer',
  businessId: 'customer-1',
  originalName: 'notes.txt',
  format: 'txt',
  byteSize: 45,
  version: 1,
  previousVersionId: null,
  status: 'READY',
  chunkCount: 1,
  parseAttempts: 1,
  errorCode: null,
  createdAt: '2026-11-15T08:00:00.000Z',
  updatedAt: '2026-11-15T08:00:00.000Z',
};
const page = { items: [row], total: 1, page: 1, pageSize: 10 };
function panel(canManage = true, canImportToJitword = false) {
  return mount(LocalDocumentsPanel, {
    props: {
      businessType: 'customer',
      businessId: 'customer-1',
      canManage,
      canImportToJitword,
    },
    global: {
      plugins: [TDesign],
      stubs: {
        FormDialog: {
          props: ['visible', 'title', 'confirmText'],
          emits: ['confirm', 'update:visible'],
          template:
            '<div v-if="visible" class="form-dialog"><h3>{{title}}</h3><slot/><button @click="$emit(\'confirm\')">{{confirmText}}</button><button class="cancel" @click="$emit(\'update:visible\', false)">取消</button></div>',
        },
        TDrawer: {
          props: ['visible'],
          template: '<div v-if="visible" class="text-drawer"><slot/></div>',
        },
      },
    },
  });
}
function dialogInput(wrapper: ReturnType<typeof panel>) {
  return wrapper.find('.form-dialog input');
}
function dialogInputValue(wrapper: ReturnType<typeof panel>) {
  return (dialogInput(wrapper).element as HTMLInputElement).value;
}
async function findAndClick(wrapper: ReturnType<typeof panel>, text: string, index = 0) {
  const matches = wrapper.findAll('button').filter((button) => button.text() === text);
  expect(matches.length).toBeGreaterThan(index);
  await matches[index].trigger('click');
  await flushPromises();
}
async function openNewUpload(wrapper: ReturnType<typeof panel>) {
  await findAndClick(wrapper, '上传文档');
}
async function selectFile(wrapper: ReturnType<typeof panel>, file: File) {
  const input = wrapper.find('.form-dialog input[type="file"]');
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true });
  await input.trigger('change');
  await flushPromises();
  await wrapper.vm.$nextTick();
}
async function removeSelectedFile(wrapper: ReturnType<typeof panel>) {
  wrapper.findComponent(Upload).vm.$emit('update:modelValue', []);
  await flushPromises();
  await wrapper.vm.$nextTick();
}
function uploadedFiles(wrapper: ReturnType<typeof panel>) {
  return wrapper.findComponent(Upload).props('modelValue') as Array<{ name?: string }>;
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(localDocumentsApi.list).mockResolvedValue(page);
  vi.mocked(localDocumentsApi.search).mockResolvedValue({
    items: [],
    total: 0,
    page: 1,
    pageSize: 10,
    elapsedMs: 7,
  });
});
describe('local business documents', () => {
  it('does not expose a second per-file collaboration entry in the upload list', async () => {
    const docx = { ...row, format: 'docx', originalName: 'interview.docx' };
    vi.mocked(localDocumentsApi.list).mockResolvedValue({ ...page, items: [docx] });
    const wrapper = panel(true, true);
    await flushPromises();
    expect(wrapper.text()).not.toContain('导入协同编辑');
    expect(wrapper.text()).not.toContain('在线编辑 / 协同编辑');
    wrapper.unmount();

    const reader = panel(false, true);
    await flushPromises();
    expect(reader.text()).not.toContain('导入协同编辑');
    reader.unmount();
  });
  it('uses the selected business scope and hides writes for readers', async () => {
    const wrapper = panel(false);
    await flushPromises();
    expect(localDocumentsApi.list).toHaveBeenCalledWith(
      expect.objectContaining({ businessType: 'customer', businessId: 'customer-1' }),
      { signal: expect.any(AbortSignal) },
    );
    expect(wrapper.text()).toContain('客户访谈');
    expect(wrapper.text()).toContain('可检索');
    for (const action of ['上传文档', '编辑信息', '新版本', '删除'])
      expect(wrapper.text()).not.toContain(action);
    wrapper.unmount();
  });
  it('uploads the actual file with its business relation and category', async () => {
    vi.mocked(localDocumentsApi.upload).mockResolvedValue(row);
    const wrapper = panel();
    await flushPromises();
    await wrapper
      .findAll('button')
      .find((b) => b.text() === '上传文档')!
      .trigger('click');
    await wrapper.find('.form-dialog input').setValue('项目材料');
    const file = new File(['真实文件正文'], 'real.txt', { type: 'text/plain' });
    wrapper
      .findComponent(Upload)
      .vm.$emit('update:modelValue', [{ name: 'real.txt', raw: file, status: 'waiting' }]);
    await flushPromises();
    await wrapper
      .find('.form-dialog')
      .findAll('button')
      .find((button) => button.text() === '上传并解析')!
      .trigger('click');
    await flushPromises();
    const form = vi.mocked(localDocumentsApi.upload).mock.calls[0][0];
    expect(form.get('name')).toBe('项目材料');
    expect(form.get('businessId')).toBe('customer-1');
    expect(form.get('file')).toBeInstanceOf(File);
    expect(form.get('category')).toBe('OTHER');
    wrapper.unmount();
  });
  it('renders evidence as escaped text and opens the correct source page', async () => {
    const text = '<img src=x onerror=alert(1)>付款周期';
    vi.mocked(localDocumentsApi.search).mockResolvedValue({
      items: [
        {
          chunkId: 'chunk-1',
          documentId: row.id,
          name: row.name,
          category: row.category,
          businessType: row.businessType,
          businessId: row.businessId,
          version: 1,
          ordinal: 24,
          locator: '第 25 段',
          text,
          score: 2,
        },
      ],
      total: 1,
      page: 1,
      pageSize: 10,
      elapsedMs: 9,
    });
    vi.mocked(localDocumentsApi.chunks).mockResolvedValue({
      document: row,
      items: [{ id: 'chunk-1', ordinal: 24, locator: '第 25 段', text }],
      total: 25,
      page: 2,
      pageSize: 20,
    });
    const wrapper = panel();
    await flushPromises();
    await wrapper.find('input').setValue('付款周期');
    await wrapper
      .findAll('button')
      .find((b) => b.text() === '检索正文')!
      .trigger('click');
    await flushPromises();
    expect(wrapper.find('.local-documents__text').text()).toBe(text);
    expect(wrapper.find('img[src=x]').exists()).toBe(false);
    await wrapper
      .findAll('button')
      .find((b) => b.text() === '定位原文')!
      .trigger('click');
    await flushPromises();
    expect(localDocumentsApi.chunks).toHaveBeenCalledWith(row.id, 2);
    expect(wrapper.text()).toContain('第 25 段');
    wrapper.unmount();
  });
  it('reports search errors and does not call the API for incomplete input', async () => {
    const wrapper = panel();
    await flushPromises();
    await wrapper
      .findAll('button')
      .find((b) => b.text() === '检索正文')!
      .trigger('click');
    await flushPromises();
    expect(localDocumentsApi.search).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain('至少两个字符');
    vi.mocked(localDocumentsApi.search).mockRejectedValue(new Error('检索暂时不可用'));
    await wrapper.find('input').setValue('客户预算');
    await wrapper
      .findAll('button')
      .find((b) => b.text() === '检索正文')!
      .trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('检索暂时不可用');
    wrapper.unmount();
  });
  it('does not display a stale business response after switching records', async () => {
    let resolveOld!: (value: typeof page) => void;
    vi.mocked(localDocumentsApi.list).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveOld = resolve;
      }),
    );
    const wrapper = panel();
    vi.mocked(localDocumentsApi.list).mockResolvedValue({ ...page, items: [], total: 0 });
    await wrapper.setProps({ businessId: 'customer-2' });
    await flushPromises();
    resolveOld(page);
    await flushPromises();
    expect(wrapper.text()).not.toContain(row.name);
    wrapper.unmount();
  });
  it('opens a new upload with an empty name and the auto-fill placeholder', async () => {
    const wrapper = panel();
    await flushPromises();
    await openNewUpload(wrapper);
    expect(dialogInputValue(wrapper)).toBe('');
    expect(dialogInput(wrapper).attributes('placeholder')).toBe(
      '选择文件后自动获取，也可手动填写',
    );
    wrapper.unmount();
  });
  it('fills the document name immediately from a real file selection', async () => {
    const wrapper = panel();
    await flushPromises();
    await openNewUpload(wrapper);
    await selectFile(
      wrapper,
      new File(['合同正文'], '04_技术服务合同.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
    );
    expect(dialogInputValue(wrapper)).toBe('04_技术服务合同');
    wrapper.unmount();
  });
  it('removes only the last file extension', async () => {
    const wrapper = panel();
    await flushPromises();
    await openNewUpload(wrapper);
    await selectFile(wrapper, new File(['x'], '产品采购合同.doc', { type: 'application/msword' }));
    expect(dialogInputValue(wrapper)).toBe('产品采购合同');
    await selectFile(wrapper, new File(['x'], '客户需求说明.txt', { type: 'text/plain' }));
    expect(dialogInputValue(wrapper)).toBe('客户需求说明');
    await selectFile(
      wrapper,
      new File(['x'], '产品报价单.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    );
    expect(dialogInputValue(wrapper)).toBe('产品报价单');
    wrapper.unmount();
  });
  it('keeps Chinese long names, prefixes and version numbers', async () => {
    const wrapper = panel();
    await flushPromises();
    await openNewUpload(wrapper);
    await selectFile(wrapper, new File(['x'], '技术方案.V2.1.docx', { type: 'application/msword' }));
    expect(dialogInputValue(wrapper)).toBe('技术方案.V2.1');
    await selectFile(
      wrapper,
      new File(['x'], '电子档案系统_本窗口完整工作总结_2026-10-27.docx', {
        type: 'application/msword',
      }),
    );
    expect(dialogInputValue(wrapper)).toBe('电子档案系统_本窗口完整工作总结_2026-10-27');
    wrapper.unmount();
  });
  it('does not overwrite a name typed before selecting the file', async () => {
    const wrapper = panel();
    await flushPromises();
    await openNewUpload(wrapper);
    await dialogInput(wrapper).setValue('客户正式合同');
    await selectFile(wrapper, new File(['x'], '04_技术服务合同.docx', { type: 'application/msword' }));
    expect(dialogInputValue(wrapper)).toBe('客户正式合同');
    wrapper.unmount();
  });
  it('allows manual edits after auto naming', async () => {
    const wrapper = panel();
    await flushPromises();
    await openNewUpload(wrapper);
    await selectFile(wrapper, new File(['x'], '技术合同.docx', { type: 'application/msword' }));
    await dialogInput(wrapper).setValue('客户正式技术合同');
    expect(dialogInputValue(wrapper)).toBe('客户正式技术合同');
    wrapper.unmount();
  });
  it('updates the auto name when a different file replaces the previous one', async () => {
    const wrapper = panel();
    await flushPromises();
    await openNewUpload(wrapper);
    await selectFile(wrapper, new File(['x'], '技术合同.docx', { type: 'application/msword' }));
    await selectFile(wrapper, new File(['x'], '采购合同.docx', { type: 'application/msword' }));
    expect(dialogInputValue(wrapper)).toBe('采购合同');
    wrapper.unmount();
  });
  it('preserves a manually edited name when another file is selected', async () => {
    const wrapper = panel();
    await flushPromises();
    await openNewUpload(wrapper);
    await selectFile(wrapper, new File(['x'], '技术合同.docx', { type: 'application/msword' }));
    await dialogInput(wrapper).setValue('客户正式合同');
    await selectFile(wrapper, new File(['x'], '采购合同.docx', { type: 'application/msword' }));
    expect(dialogInputValue(wrapper)).toBe('客户正式合同');
    wrapper.unmount();
  });
  it('clears an auto-generated name when the file is removed', async () => {
    const wrapper = panel();
    await flushPromises();
    await openNewUpload(wrapper);
    await selectFile(wrapper, new File(['x'], '技术合同.docx', { type: 'application/msword' }));
    await removeSelectedFile(wrapper);
    expect(dialogInputValue(wrapper)).toBe('');
    wrapper.unmount();
  });
  it('keeps a manual name when the file is removed', async () => {
    const wrapper = panel();
    await flushPromises();
    await openNewUpload(wrapper);
    await selectFile(wrapper, new File(['x'], '技术合同.docx', { type: 'application/msword' }));
    await dialogInput(wrapper).setValue('客户正式合同');
    await removeSelectedFile(wrapper);
    expect(dialogInputValue(wrapper)).toBe('客户正式合同');
    wrapper.unmount();
  });
  it('restores auto naming after the user clears the name', async () => {
    const wrapper = panel();
    await flushPromises();
    await openNewUpload(wrapper);
    await selectFile(wrapper, new File(['x'], '技术合同.docx', { type: 'application/msword' }));
    await dialogInput(wrapper).setValue('');
    await selectFile(wrapper, new File(['x'], '采购合同.docx', { type: 'application/msword' }));
    expect(dialogInputValue(wrapper)).toBe('采购合同');
    wrapper.unmount();
  });
  it('keeps the existing document name when uploading a new version', async () => {
    const wrapper = panel();
    await flushPromises();
    await findAndClick(wrapper, '新版本');
    expect(wrapper.find('.form-dialog h3').text()).toBe('上传文档新版本');
    expect(dialogInputValue(wrapper)).toBe('客户访谈');
    await selectFile(wrapper, new File(['x'], '新版本附件.docx', { type: 'application/msword' }));
    expect(dialogInputValue(wrapper)).toBe('客户访谈');
    wrapper.unmount();
  });
  it('does not run file auto naming while editing document metadata', async () => {
    const wrapper = panel();
    await flushPromises();
    await findAndClick(wrapper, '编辑文档信息');
    expect(wrapper.find('.form-dialog h3').text()).toBe('编辑文档信息');
    expect(dialogInputValue(wrapper)).toBe('客户访谈');
    expect(wrapper.find('.form-dialog input[type="file"]').exists()).toBe(false);
    wrapper.unmount();
  });
  it('clears file and name state after cancelling the dialog', async () => {
    const wrapper = panel();
    await flushPromises();
    await openNewUpload(wrapper);
    await selectFile(wrapper, new File(['x'], '技术合同.docx', { type: 'application/msword' }));
    await dialogInput(wrapper).setValue('临时名称');
    await wrapper.find('.form-dialog .cancel').trigger('click');
    await flushPromises();
    await openNewUpload(wrapper);
    expect(dialogInputValue(wrapper)).toBe('');
    expect(uploadedFiles(wrapper)).toEqual([]);
    wrapper.unmount();
  });
  it('keeps the chosen file and final name after an upload failure', async () => {
    vi.mocked(localDocumentsApi.upload).mockRejectedValue(new Error('上传服务不可用'));
    const wrapper = panel();
    await flushPromises();
    await openNewUpload(wrapper);
    await selectFile(wrapper, new File(['x'], '技术合同.docx', { type: 'application/msword' }));
    await dialogInput(wrapper).setValue('客户正式合同');
    await findAndClick(wrapper, '上传并解析');
    expect(wrapper.find('.form-dialog').exists()).toBe(true);
    expect(dialogInputValue(wrapper)).toBe('客户正式合同');
    expect(uploadedFiles(wrapper)).toHaveLength(1);
    expect(wrapper.text()).toContain('上传服务不可用');
    wrapper.unmount();
  });
  it('submits the final name and keeps the original file name', async () => {
    vi.mocked(localDocumentsApi.upload).mockResolvedValue(row);
    const wrapper = panel();
    await flushPromises();
    await openNewUpload(wrapper);
    await selectFile(wrapper, new File(['x'], '04_技术服务合同.docx', { type: 'application/msword' }));
    await dialogInput(wrapper).setValue('客户正式技术合同');
    await findAndClick(wrapper, '上传并解析');
    const form = vi.mocked(localDocumentsApi.upload).mock.calls[0][0];
    expect(form.get('name')).toBe('客户正式技术合同');
    expect((form.get('file') as File).name).toBe('04_技术服务合同.docx');
    wrapper.unmount();
  });
  it('does not auto name or replace state for an unsupported file type', async () => {
    const wrapper = panel();
    await flushPromises();
    await openNewUpload(wrapper);
    await selectFile(wrapper, new File(['x'], '技术合同.docx', { type: 'application/msword' }));
    expect(dialogInputValue(wrapper)).toBe('技术合同');
    await selectFile(wrapper, new File(['x'], 'malware.exe', { type: 'application/octet-stream' }));
    expect(dialogInputValue(wrapper)).toBe('技术合同');
    expect(uploadedFiles(wrapper)).toHaveLength(1);
    expect(uploadedFiles(wrapper)[0].name).toBe('技术合同.docx');
    expect(wrapper.text()).toContain('仅支持 TXT、DOC、DOCX 和 XLSX 文件');
    wrapper.unmount();
  });
  it('does not auto name or replace state for an oversized file', async () => {
    const wrapper = panel();
    await flushPromises();
    await openNewUpload(wrapper);
    await selectFile(wrapper, new File(['x'], '技术合同.docx', { type: 'application/msword' }));
    const oversized = new File(['x'], '超大文件.docx', { type: 'application/msword' });
    Object.defineProperty(oversized, 'size', { value: 11 * 1024 * 1024 });
    await selectFile(wrapper, oversized);
    expect(dialogInputValue(wrapper)).toBe('技术合同');
    expect(uploadedFiles(wrapper)).toHaveLength(1);
    expect(uploadedFiles(wrapper)[0].name).toBe('技术合同.docx');
    wrapper.unmount();
  });
  it('truncates an overlong auto name and keeps the original file name', async () => {
    vi.mocked(localDocumentsApi.upload).mockResolvedValue(row);
    const longName = '文'.repeat(220) + '.docx';
    const wrapper = panel();
    await flushPromises();
    await openNewUpload(wrapper);
    await selectFile(wrapper, new File(['x'], longName, { type: 'application/msword' }));
    expect(dialogInputValue(wrapper)).toHaveLength(191);
    expect(wrapper.text()).toContain('文档名称已截断');
    await findAndClick(wrapper, '上传并解析');
    const form = vi.mocked(localDocumentsApi.upload).mock.calls[0][0];
    expect((form.get('name') as string)).toHaveLength(191);
    expect((form.get('file') as File).name).toBe(longName);
    wrapper.unmount();
  });
  it('does not expose an upload entry for users without management permission', async () => {
    const wrapper = panel(false);
    await flushPromises();
    expect(wrapper.findAll('button').some((button) => button.text() === '上传文档')).toBe(false);
    wrapper.unmount();
  });
});
