<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { MessagePlugin } from 'tdesign-vue-next';
import {
  approvalsApi,
  approvalLabels,
  type ApprovalTemplate,
  type ApprovalNode,
} from '@/services/approvals';
import { ApiError } from '@/services/http';
import { useAuthStore } from '@/stores/auth';
import FormDialog from '@/components/crm/FormDialog.vue';
import DataTable from '@/components/crm/DataTable.vue';
import PageToolbar from '@/components/crm/PageToolbar.vue';
import ErrorState from '@/components/crm/ErrorState.vue';
const auth = useAuthStore(),
  rows = ref<ApprovalTemplate[]>([]),
  loading = ref(false),
  error = ref(''),
  page = ref(1),
  total = ref(0),
  visible = ref(false),
  busy = ref(false),
  formError = ref(''),
  editing = ref<ApprovalTemplate | null>(null),
  users = ref<Array<{ label: string; value: string }>>([]),
  roles = ref<Array<{ label: string; value: string }>>([]);
const blank = (): ApprovalNode => ({
  name: '',
  approverType: 'USER',
  approverIds: [],
  rule: 'ANY',
});
const draft = reactive({
  name: '',
  description: '',
  businessType: 'quote' as 'quote' | 'contract' | 'contract_amendment',
  nodes: [blank()],
});
const can = (action: string) => auth.hasPermission('approval:template:' + action);
async function load() {
  loading.value = true;
  error.value = '';
  try {
    const d = await approvalsApi.templates({ page: page.value, pageSize: 20 });
    rows.value = d.items;
    total.value = d.total;
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '模板加载失败，请重试';
  } finally {
    loading.value = false;
  }
}
async function edit(row?: ApprovalTemplate) {
  formError.value = '';
  editing.value = row ?? null;
  Object.assign(
    draft,
    row
      ? {
          name: row.name,
          description: row.description,
          businessType: row.businessType,
          nodes: row.nodes.map((n) => ({
            name: n.name,
            approverType: n.approverType,
            approverIds: [...n.approverIds],
            rule: n.rule,
          })),
        }
      : { name: '', description: '', businessType: 'quote', nodes: [blank()] },
  );
  visible.value = true;
  try {
    const c = await approvalsApi.choices();
    users.value = c.users.map((u) => ({ label: u.displayName, value: u.id }));
    roles.value = c.roles.map((r) => ({ label: r.name, value: r.id }));
  } catch (e) {
    formError.value = e instanceof ApiError ? e.message : '审批人选项加载失败';
  }
}
async function save() {
  if (busy.value) return;
  if (!draft.name.trim() || draft.nodes.some((n) => !n.name.trim() || !n.approverIds.length)) {
    formError.value = '请填写模板名称，并完整配置每个节点';
    return;
  }
  busy.value = true;
  try {
    await approvalsApi.saveTemplate(
      { ...draft, expectedUpdatedAt: editing.value?.updatedAt },
      editing.value?.id,
    );
    visible.value = false;
    MessagePlugin.success('模板草稿已保存');
    await load();
  } catch (e) {
    formError.value = e instanceof ApiError ? e.message : '保存失败，请重试';
  } finally {
    busy.value = false;
  }
}
async function transition(row: ApprovalTemplate, value: string) {
  if (busy.value) return;
  busy.value = true;
  try {
    await approvalsApi.templateAction(row.id, value);
    MessagePlugin.success(value === 'publish' ? '模板已发布' : '模板已停用');
    await load();
  } catch {
    /* HTTP service displays the safe API message. */
  } finally {
    busy.value = false;
  }
}
function move(index: number, direction: number) {
  const target = index + direction;
  if (target < 0 || target >= draft.nodes.length) return;
  [draft.nodes[index], draft.nodes[target]] = [draft.nodes[target], draft.nodes[index]];
}
onMounted(load);
</script>
<template>
  <section class="doccrm-page crm-page">
    <AppPageHeader
      title="审批模板管理"
      description="维护审批节点与流程版本，发布后保留历史配置。"
    />
    <div class="crm-panel">
      <PageToolbar
        ><span class="doccrm-text-secondary">流程模板</span>
        <template #actions
          ><t-button variant="outline" @click="load">刷新</t-button
          ><t-button v-if="can('create')" @click="edit()">创建模板</t-button></template
        ></PageToolbar
      ><t-alert
        theme="info"
        message="发布后的流程按版本保留。编辑已发布或已停用模板会创建新草稿版本；新版本发布后替代同系列旧版本。审批人需拥有对应业务数据访问权限。"
      /><ErrorState v-if="error" :message="error" @retry="load" /><DataTable
        v-else
        :loading="loading"
        :data="rows"
        :columns="[
          { colKey: 'name', title: '模板名称', minWidth: 180 },
          { colKey: 'businessType', title: '业务类型', width: 110 },
          { colKey: 'version', title: '版本', width: 90 },
          { colKey: 'status', title: '状态', width: 110 },
          { colKey: 'nodes', title: '节点配置', minWidth: 280 },
          { colKey: 'actions', title: '操作', width: 250 },
        ]"
        ><template #businessType="{ row }">{{ approvalLabels[row.businessType] }}</template
        ><template #version="{ row }">V{{ row.version }}</template
        ><template #status="{ row }"
          ><t-tag>{{ approvalLabels[row.status] }}</t-tag></template
        ><template #nodes="{ row }"
          ><div v-for="(node, i) in row.nodes" :key="i">
            {{ i + 1 }}. {{ node.name }} · {{ node.rule === 'ANY' ? '任意一人' : '所有人' }} ·
            {{ node.approverType === 'USER' ? '指定用户' : '指定角色' }}
          </div></template
        ><template #actions="{ row }"
          ><t-space
            ><t-link v-if="can('update')" @click="edit(row)">编辑</t-link
            ><t-link
              v-if="row.status === 'DRAFT' && can('publish')"
              :disabled="busy"
              @click="transition(row, 'publish')"
              >发布</t-link
            ><t-link
              v-if="row.status === 'PUBLISHED' && can('disable')"
              :disabled="busy"
              theme="danger"
              @click="transition(row, 'disable')"
              >停用</t-link
            ></t-space
          ></template
        ></DataTable
      ><t-pagination
        v-model="page"
        :page-size="20"
        :total="total"
        :show-page-size="false"
        @change="load"
      />
    </div>
    <FormDialog
      v-model:visible="visible"
      :title="editing ? '编辑审批模板' : '创建审批模板'"
      :busy="busy"
      width="min(900px, 96vw)"
      @confirm="save"
      ><t-alert v-if="formError" theme="error" :message="formError" /><t-alert
        v-if="editing && editing.status !== 'DRAFT'"
        theme="info"
        :message="'保存后创建 V' + (editing.version + 1) + ' 草稿，历史流程保持原版本。'"
      /><t-form label-align="top" class="approval-template-form"
        ><t-form-item label="模板名称"
          ><t-input v-model="draft.name" :maxlength="191" /></t-form-item
        ><t-form-item label="业务类型"
          ><t-select
            v-model="draft.businessType"
            :disabled="!!editing"
            :options="[
              { value: 'quote', label: '报价' },
              { value: 'contract', label: '合同' },
              { value: 'contract_amendment', label: '合同变更' },
            ]" /></t-form-item
        ><t-form-item label="模板说明"
          ><t-textarea v-model="draft.description" :maxlength="2000"
        /></t-form-item>
        <div v-for="(node, index) in draft.nodes" :key="index" class="node-editor">
          <t-space break-line
            ><strong>节点 {{ index + 1 }}</strong
            ><t-button size="small" :disabled="index === 0" @click="move(index, -1)">上移</t-button
            ><t-button
              size="small"
              :disabled="index === draft.nodes.length - 1"
              @click="move(index, 1)"
              >下移</t-button
            ><t-button
              size="small"
              theme="danger"
              variant="text"
              :disabled="draft.nodes.length === 1"
              @click="draft.nodes.splice(index, 1)"
              >删除节点</t-button
            ></t-space
          ><t-form-item label="节点名称"
            ><t-input v-model="node.name" :maxlength="100" /></t-form-item
          ><t-form-item label="审批人类型"
            ><t-select
              v-model="node.approverType"
              :options="[
                { value: 'USER', label: '指定用户' },
                { value: 'ROLE', label: '指定角色' },
              ]"
              @change="node.approverIds = []" /></t-form-item
          ><t-form-item label="审批人"
            ><t-select
              v-model="node.approverIds"
              multiple
              filterable
              :options="node.approverType === 'USER' ? users : roles"
              placeholder="请选择审批用户或角色" /></t-form-item
          ><t-form-item label="节点规则"
            ><t-select
              v-model="node.rule"
              :options="[
                { value: 'ANY', label: '任意一人通过即可' },
                { value: 'ALL', label: '所有审批人均需通过' },
              ]"
          /></t-form-item>
        </div>
        <t-button
          variant="outline"
          :disabled="draft.nodes.length >= 20"
          @click="draft.nodes.push(blank())"
          >添加审批节点</t-button
        ></t-form
      ></FormDialog
    >
  </section>
</template>
<style scoped>
.approval-template-form {
  max-height: 65vh;
  overflow-y: auto;
  padding-right: 12px;
}
.node-editor {
  padding: 16px;
  margin: 16px 0;
  border: 1px solid var(--td-border-level-2-color);
  border-radius: var(--crm-radius-control);
}
.node-editor :deep(.t-form-item) {
  margin-top: 12px;
}
section > :deep(.t-alert) {
  margin-bottom: 16px;
}

:deep(.t-collapse-panel) {
  margin-bottom: 12px;
  border-radius: var(--crm-radius-control);
}
:deep(.t-table td) {
  vertical-align: middle;
}
</style>
