<script setup lang="ts">
import { toUserMessage } from '@/utils/user-message';
import { onMounted, reactive, ref } from 'vue';
import { MessagePlugin } from 'tdesign-vue-next';
import FormDialog from '@/components/crm/FormDialog.vue';
import { aiApi, AI_ERROR_LABELS, type AiProvider, type AiCall } from '@/services/ai';
import { useAuthStore } from '@/stores/auth';
const auth = useAuthStore();
const items = ref<AiProvider[]>([]);
const calls = ref<AiCall[]>([]);
const loading = ref(false);
const error = ref('');
const visible = ref(false);
const saving = ref(false);
const formError = ref('');
const active = ref<AiProvider | null>(null);
const testing = reactive(new Set<string>());
const testResults = reactive<Record<string, string>>({});
const totals = ref<{
  calls: string;
  promptTokens: string | null;
  completionTokens: string | null;
  unknownUsageCalls: string;
} | null>(null);
const draft = reactive({
  name: '',
  baseUrl: 'http://127.0.0.1:11434/v1',
  model: '',
  apiKey: '',
  clearKey: false,
  enabled: true,
  temperature: 0.2 as number | null,
  maxTokens: 2048,
  tokenParameter: 'max_tokens' as AiProvider['tokenParameter'],
  includeUsage: true,
  timeoutMs: 60000,
  retries: 1,
});
async function load() {
  loading.value = true;
  error.value = '';
  try {
    items.value = (await aiApi.providers()).items;
    await loadCalls();
  } catch (cause) {
    error.value = toUserMessage(cause, '模型配置加载失败');
  } finally {
    loading.value = false;
  }
}
async function loadCalls() {
  if (auth.hasPermission('ai:logs:read')) {
    const result = await aiApi.calls();
    calls.value = result.items;
    totals.value = result.totals;
  }
}
function edit(row?: AiProvider) {
  active.value = row || null;
  Object.assign(draft, {
    name: row?.name || '',
    baseUrl: row?.baseUrl || 'http://127.0.0.1:11434/v1',
    model: row?.model || '',
    apiKey: '',
    clearKey: false,
    enabled: row?.enabled ?? true,
    temperature: row ? row.temperature : 0.2,
    maxTokens: row?.maxTokens || 2048,
    tokenParameter: row?.tokenParameter || 'max_tokens',
    includeUsage: row?.includeUsage ?? true,
    timeoutMs: row?.timeoutMs || 60000,
    retries: row?.retries ?? 1,
  });
  formError.value = '';
  visible.value = true;
}
async function save() {
  saving.value = true;
  formError.value = '';
  try {
    await aiApi.saveProvider(
      { ...draft, apiKey: draft.apiKey || undefined, expectedVersion: active.value?.version },
      active.value?.id,
    );
    draft.apiKey = '';
    visible.value = false;
    MessagePlugin.success('服务商配置已保存');
    await load();
  } catch (cause) {
    formError.value = toUserMessage(cause, '保存失败');
  } finally {
    saving.value = false;
  }
}
async function test(row: AiProvider) {
  testing.add(row.id);
  testResults[row.id] = '正在测试连接';
  try {
    const result = await aiApi.testProvider(row.id);
    testResults[row.id] = result.success
      ? '连接测试成功'
      : AI_ERROR_LABELS[result.errorCode || ''] || '连接测试失败';
    await loadCalls();
  } catch {
    testResults[row.id] = '连接测试失败';
  } finally {
    testing.delete(row.id);
  }
}
async function makeDefault(row: AiProvider) {
  try {
    await aiApi.setDefault(row.id);
    await load();
  } catch {
    /* Shared feedback */
  }
}
onMounted(() => void load());
</script>
<template>
  <div class="doccrm-page">
    <AppPageHeader
      title="模型服务商"
      description="配置企业授权的模型服务，为文档问答与业务分析选择默认模型。"
      ><template #actions
        ><t-button v-if="auth.hasPermission('ai:provider:manage')" @click="edit()"
          >新增服务商</t-button
        ></template
      ></AppPageHeader
    >
    <t-alert v-if="error" theme="error" :message="error" />
    <t-card :bordered="false" title="服务商与模型" :loading="loading">
      <t-alert
        theme="info"
        message="密钥保存后不再显示。支持 Chat Completions 兼容服务；外部或内网模型地址须由服务端授权来源。连接测试会实际调用所选模型。"
      />
      <div class="crm-table-wrap">
        <t-table
          :data="items"
          row-key="id"
          :columns="[
            { colKey: 'name', title: '服务商', minWidth: 220 },
            { colKey: 'model', title: '模型', minWidth: 160 },
            { colKey: 'state', title: '状态', width: 160 },
            { colKey: 'actions', title: '操作', width: 260 },
          ]"
        >
          <template #empty>尚未配置模型服务商</template>
          <template #name="{ row }"
            ><strong>{{ row.name }}</strong>
            <p class="provider-meta">{{ row.baseUrl }}</p>
            <p v-if="testResults[row.id]" class="provider-meta">
              {{ testResults[row.id] }}
            </p></template
          >
          <template #state="{ row }"
            ><t-tag :theme="row.enabled ? 'success' : 'default'" variant="light">{{
              row.enabled ? '已启用' : '已停用'
            }}</t-tag
            ><t-tag v-if="row.isDefault" theme="primary" variant="light">默认</t-tag>
            <p class="provider-meta">{{ row.hasKey ? '已保存密钥' : '未配置密钥' }}</p></template
          >
          <template #actions="{ row }"
            ><t-space :size="4"
              ><t-button
                v-if="auth.hasPermission('ai:provider:test')"
                variant="text"
                :loading="testing.has(row.id)"
                :disabled="!row.enabled"
                @click="test(row)"
                >测试连接</t-button
              ><template v-if="auth.hasPermission('ai:provider:manage')"
                ><t-button variant="text" @click="edit(row)">编辑</t-button
                ><t-button
                  variant="text"
                  :disabled="row.isDefault || !row.enabled"
                  @click="makeDefault(row)"
                  >设为默认</t-button
                ></template
              ></t-space
            ></template
          >
        </t-table>
      </div>
    </t-card>
    <t-card v-if="auth.hasPermission('ai:logs:read')" :bordered="false" title="我的调用记录与用量">
      <p v-if="totals" class="provider-meta">
        共 {{ totals.calls }} 次调用 · 输入 {{ totals.promptTokens || 0 }} Token · 输出
        {{ totals.completionTokens || 0 }} Token · {{ totals.unknownUsageCalls }} 次调用未返回用量
      </p>
      <div class="crm-table-wrap">
        <t-table
          :data="calls"
          row-key="id"
          :columns="[
            { colKey: 'model', title: '模型', minWidth: 160 },
            { colKey: 'status', title: '结果', width: 160 },
            { colKey: 'durationMs', title: '耗时（毫秒）', width: 130 },
            { colKey: 'attempts', title: '尝试次数', width: 100 },
            { colKey: 'createdAt', title: '时间', width: 190 },
          ]"
          ><template #empty>暂无调用记录</template
          ><template #status="{ row }">{{
            row.status === 'SUCCESS'
              ? '成功'
              : row.status === 'CANCELLED'
                ? '已终止'
                : AI_ERROR_LABELS[row.errorCode] || '调用失败'
          }}</template
          ><template #createdAt="{ row }">{{
            new Date(row.createdAt).toLocaleString('zh-CN', { hour12: false })
          }}</template></t-table
        >
      </div>
    </t-card>
    <FormDialog
      v-model:visible="visible"
      :title="active ? '编辑服务商' : '新增服务商'"
      :busy="saving"
      width="720px"
      @confirm="save"
    >
      <t-alert v-if="formError" theme="error" :message="formError" />
      <t-form :data="draft" label-align="top" class="provider-form">
        <t-form-item label="服务商名称" required
          ><t-input v-model="draft.name" :maxlength="100"
        /></t-form-item>
        <t-form-item label="模型名称" required
          ><t-input
            v-model="draft.model"
            placeholder="填写服务商实际支持的模型标识"
            :maxlength="191"
        /></t-form-item>
        <t-form-item label="API 基础地址" class="provider-wide" required
          ><t-input v-model="draft.baseUrl" placeholder="例如 http://127.0.0.1:11434/v1"
        /></t-form-item>
        <t-form-item label="API Key" class="provider-wide"
          ><t-input
            v-model="draft.apiKey"
            type="password"
            autocomplete="new-password"
            :placeholder="active?.hasKey ? '已保存；留空保留原密钥' : '本地无认证服务可以留空'"
        /></t-form-item>
        <t-form-item v-if="active?.hasKey" label="清除已存密钥"
          ><t-switch v-model="draft.clearKey"
        /></t-form-item>
        <t-form-item label="启用服务商"><t-switch v-model="draft.enabled" /></t-form-item>
        <t-form-item label="最大输出 Token"
          ><t-input-number v-model="draft.maxTokens" :min="16" :max="8192"
        /></t-form-item>
        <t-form-item label="温度（留空不发送）"
          ><t-input-number
            v-model="draft.temperature"
            :min="0"
            :max="2"
            :step="0.1"
            :allow-input-over-limit="false"
        /></t-form-item>
        <t-form-item label="Token 参数"
          ><t-select
            v-model="draft.tokenParameter"
            :options="[
              { label: 'max_tokens', value: 'max_tokens' },
              { label: 'max_completion_tokens', value: 'max_completion_tokens' },
            ]"
        /></t-form-item>
        <t-form-item label="请求流式用量"><t-switch v-model="draft.includeUsage" /></t-form-item>
        <t-form-item label="单次超时（毫秒）"
          ><t-input-number v-model="draft.timeoutMs" :min="1000" :max="120000" :step="1000"
        /></t-form-item>
        <t-form-item label="失败重试次数"
          ><t-input-number v-model="draft.retries" :min="0" :max="2"
        /></t-form-item>
      </t-form>
    </FormDialog>
  </div>
</template>
<style scoped>
.provider-meta {
  font-size: var(--crm-font-caption);
  color: var(--td-text-color-secondary);
  overflow-wrap: anywhere;
  line-height: 1.7;
}
.provider-form {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 20px;
}
.provider-wide {
  grid-column: 1/-1;
}
.provider-form :deep(.t-input-number) {
  width: 100%;
}
@media (max-width: 640px) {
  .provider-form {
    grid-template-columns: 1fr;
  }
}
</style>
