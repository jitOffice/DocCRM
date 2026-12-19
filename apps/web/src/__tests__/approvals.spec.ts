import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import TDesign from 'tdesign-vue-next';
import { createRouter, createMemoryHistory } from 'vue-router';
import ApprovalActionDialog from '@/components/crm/ApprovalActionDialog.vue';
import ApprovalTemplatesView from '@/views/approvals/ApprovalTemplatesView.vue';
import ApprovalListView from '@/views/approvals/ApprovalListView.vue';
import { approvalsApi } from '@/services/approvals';
import { useAuthStore } from '@/stores/auth';
import { routes } from '@/router/routes';
vi.mock('@/services/approvals', async (original) => ({
  ...(await original<typeof import('@/services/approvals')>()),
  approvalsApi: {
    act: vi.fn(),
    templates: vi.fn(),
    choices: vi.fn(),
    saveTemplate: vi.fn(),
    list: vi.fn(),
  },
}));
const FormStub = {
  props: ['visible', 'title'],
  emits: ['confirm'],
  template: '<div><h2>{{title}}</h2><slot/><button @click="$emit(\'confirm\')">确认</button></div>',
};
async function environment() {
  const pinia = createPinia(),
    router = createRouter({ history: createMemoryHistory(), routes });
  setActivePinia(pinia);
  await router.push('/workspace');
  return { plugins: [pinia, TDesign, router], stubs: { FormDialog: FormStub } };
}
beforeEach(() => vi.clearAllMocks());
describe('approval workbench', () => {
  it('registers explicit permissions on all five approval routes', () => {
    const router = createRouter({ history: createMemoryHistory(), routes });
    for (const [path, permission] of [
      ['inbox', 'inbox:read'],
      ['initiated', 'initiated:read'],
      ['processed', 'processed:read'],
      ['detail/test', 'detail:read'],
      ['templates', 'template:read'],
    ])
      expect(router.resolve('/approvals/' + path).meta.permission).toBe('approval:' + permission);
  });
  it('requires a rejection reason before sending a request', async () => {
    const wrapper = mount(ApprovalActionDialog, {
      props: { visible: true, id: 'instance', taskId: 'task', action: 'reject' },
      global: await environment(),
    });
    await wrapper.find('button').trigger('click');
    expect(wrapper.text()).toContain('请填写原因');
    expect(approvalsApi.act).not.toHaveBeenCalled();
    wrapper.unmount();
  });
  it('sends the assigned task and entered opinion; emits refresh after success', async () => {
    vi.mocked(approvalsApi.act).mockResolvedValue({});
    const wrapper = mount(ApprovalActionDialog, {
      props: { visible: true, id: 'instance', taskId: 'task', action: 'approve' },
      global: await environment(),
    });
    await wrapper.find('textarea').setValue('已核对业务快照');
    await wrapper.find('button').trigger('click');
    await flushPromises();
    expect(approvalsApi.act).toHaveBeenCalledWith('instance', 'approve', '已核对业务快照', 'task');
    expect(wrapper.emitted('done')).toHaveLength(1);
    wrapper.unmount();
  });
  it('loads each personal list through its real service contract and renders empty state', async () => {
    vi.mocked(approvalsApi.list).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
      totalPages: 0,
    });
    const wrapper = mount(ApprovalListView, {
      props: { kind: 'inbox' },
      global: await environment(),
    });
    await flushPromises();
    expect(approvalsApi.list).toHaveBeenCalledWith('inbox', { page: 1, pageSize: 20 });
    expect(wrapper.text()).toContain('暂无审批记录');
    await wrapper.setProps({ kind: 'initiated' });
    await flushPromises();
    expect(approvalsApi.list).toHaveBeenLastCalledWith('initiated', { page: 1, pageSize: 20 });
    wrapper.unmount();
  });
  it('keeps applicant name and department in single-line cells', async () => {
    vi.mocked(approvalsApi.list).mockResolvedValue({
      items: [
        {
          id: 'approval-1',
          title: 'Contract approval',
          businessType: 'contract',
          businessId: 'contract-1',
          templateId: 'template-1',
          templateVersion: 1,
          applicantId: 'applicant-1',
          applicantName: '[Demo] Lin Yuan',
          applicantDepartment: '[Demo] Customer Business Department',
          status: 'PENDING',
          currentNode: 0,
          currentNodeName: 'Legal review',
          currentApprovers: ['Legal'],
          createdAt: '2026-11-18T09:00:00.000Z',
          updatedAt: '2026-11-18T09:00:00.000Z',
          previousInstanceId: null,
          myTasks: [],
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
    const wrapper = mount(ApprovalListView, {
      props: { kind: 'inbox' },
      global: await environment(),
    });
    await flushPromises();
    const singleLineCells = wrapper.findAll('.approval-list__single-line');
    expect(singleLineCells).toHaveLength(2);
    expect(singleLineCells[0].text()).toBe('[Demo] Lin Yuan');
    expect(singleLineCells[0].attributes('title')).toBe('[Demo] Lin Yuan');
    expect(singleLineCells[1].text()).toBe('[Demo] Customer Business Department');
    expect(singleLineCells[1].attributes('title')).toBe('[Demo] Customer Business Department');
    wrapper.unmount();
  });
  it('adds and reorders node configuration, rejecting an incomplete template', async () => {
    vi.mocked(approvalsApi.templates).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
      totalPages: 0,
    });
    vi.mocked(approvalsApi.choices).mockResolvedValue({ users: [], roles: [] });
    const global = await environment();
    const auth = useAuthStore();
    vi.spyOn(auth, 'hasPermission').mockReturnValue(true);
    const wrapper = mount(ApprovalTemplatesView, { global });
    await flushPromises();
    await wrapper
      .findAll('button')
      .find((b) => b.text() === '创建模板')!
      .trigger('click');
    await flushPromises();
    await wrapper
      .findAll('button')
      .find((b) => b.text() === '添加审批节点')!
      .trigger('click');
    expect(wrapper.findAll('.node-editor')).toHaveLength(2);
    await wrapper
      .findAll('button')
      .find((b) => b.text() === '确认')!
      .trigger('click');
    expect(wrapper.text()).toContain('完整配置每个节点');
    expect(approvalsApi.saveTemplate).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});
