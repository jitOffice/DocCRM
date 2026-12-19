<script setup lang="ts">
import { toUserMessage } from '@/utils/user-message';
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { MessagePlugin } from 'tdesign-vue-next';
import { useAuthStore } from '@/stores/auth';
import { lifecycleApi, type LifecycleKind, type PoolRecord } from '@/services/lifecycle';
import { formatDisplayDateTime } from '@/utils/display';
import FormDialog from '@/components/crm/FormDialog.vue';
const router = useRouter();
const auth = useAuthStore();
const kind = ref<LifecycleKind>('customer');
const mode = ref('pool');
const search = ref('');
const rows = ref<PoolRecord[]>([]);
const duplicates = ref<{ id: string; name: string; status: string }[]>([]);
const scopeNote = ref('');
const total = ref(0);
const page = ref(1);
const busy = ref(false);
const error = ref('');
const selected = ref<PoolRecord | null>(null);
const reason = ref('');
const visible = ref(false);
const saving = ref(false);
let generation = 0;
const choices = computed(() =>
  (
    [
      { label: '客户', value: 'customer' },
      { label: '线索', value: 'lead' },
    ] as const
  ).filter((item) =>
    auth.hasPermission(`crm:${item.value}:${mode.value === 'pool' ? 'pool:read' : 'read'}`),
  ),
);
async function load(reset = false) {
  if (reset) page.value = 1;
  const request = ++generation;
  busy.value = true;
  error.value = '';
  try {
    if (mode.value === 'pool') {
      const result = await lifecycleApi.pool(kind.value, search.value, page.value);
      if (request !== generation) return;
      rows.value = result.items;
      total.value = result.total;
    } else {
      if (search.value.trim().length < 2) throw new Error('请输入至少两个字符的名称');
      const result = await lifecycleApi.duplicates(kind.value, search.value.trim());
      if (request !== generation) return;
      duplicates.value = result.items;
      scopeNote.value = result.scopeNote;
      total.value = result.total;
    }
  } catch (cause) {
    error.value = toUserMessage(cause, '加载失败');
    rows.value = [];
    duplicates.value = [];
  } finally {
    if (request === generation) busy.value = false;
  }
}
function chooseMode() {
  if (!choices.value.some((item) => item.value === kind.value))
    kind.value = choices.value[0]?.value || 'customer';
  search.value = '';
  rows.value = [];
  duplicates.value = [];
  total.value = 0;
  if (mode.value === 'pool') void load(true);
}
function claim(row: PoolRecord) {
  selected.value = row;
  reason.value = '';
  visible.value = true;
}
async function confirm() {
  if (!selected.value || reason.value.trim().length < 2) {
    MessagePlugin.warning('请填写领取原因');
    return;
  }
  saving.value = true;
  try {
    await lifecycleApi.claim(selected.value, reason.value.trim());
    visible.value = false;
    MessagePlugin.success('领取成功，已按当前权限分配给你');
    await load();
  } catch {
    /* HTTP feedback */
  } finally {
    saving.value = false;
  }
}
onMounted(() => {
  if (choices.value[0]) kind.value = choices.value[0].value;
  void load();
});
</script>
<template>
  <div class="doccrm-page">
    <AppPageHeader
      title="公海与重复核查"
      description="公海展示可领取的业务摘要；重复核查仅覆盖当前数据范围，记录合并需要另行核对。"
    /><t-alert v-if="error" theme="error" :message="error" /><t-card :bordered="false"
      ><t-radio-group
        v-model="mode"
        variant="default-filled"
        :options="[
          { label: '公海领取', value: 'pool' },
          { label: '重复核查', value: 'duplicates' },
        ]"
        @change="chooseMode" />
      <div class="lifecycle-filter">
        <t-select v-model="kind" :options="choices" @change="load(true)" /><t-input
          v-model="search"
          clearable
          :placeholder="mode === 'pool' ? '搜索公海名称' : '输入名称核查重复（至少两字）'"
          @enter="load(true)"
        /><t-button :loading="busy" @click="load(true)">查询</t-button>
      </div>
      <t-alert
        v-if="mode === 'pool'"
        theme="info"
        message="公海摘要不含联系人、电话、邮箱或文档。领取后按当前角色和数据范围访问；领取不会自动转移历史联系人、商机或财务权限。" /><t-alert
        v-else-if="scopeNote"
        theme="info"
        :message="scopeNote" />
      <div class="crm-table-wrap">
        <t-table
          v-if="mode === 'pool'"
          row-key="id"
          :loading="busy"
          :data="rows"
          :columns="[
            { colKey: 'name', title: '名称', minWidth: 200 },
            { colKey: 'industry', title: '行业', minWidth: 120 },
            { colKey: 'poolReleasedAt', title: '进入公海时间', minWidth: 180 },
            { colKey: 'actions', title: '操作', width: 100 },
          ]"
          ><template #poolReleasedAt="{ row }">{{
            formatDisplayDateTime(row.poolReleasedAt)
          }}</template
          ><template #actions="{ row }"
            ><t-button
              v-if="auth.hasPermission(`crm:${kind}:pool:claim`)"
              variant="text"
              @click="claim(row)"
              >领取</t-button
            ></template
          ></t-table
        ><t-table
          v-else
          row-key="id"
          :loading="busy"
          :data="duplicates"
          :columns="[
            { colKey: 'name', title: '当前可见的相似记录', minWidth: 220 },
            { colKey: 'actions', title: '操作', width: 120 },
          ]"
          ><template #actions="{ row }"
            ><t-button
              variant="text"
              @click="
                router.push({
                  path: kind === 'customer' ? '/crm/customers' : '/crm/leads',
                  query: { recordId: row.id },
                })
              "
              >查看记录</t-button
            ></template
          ></t-table
        >
      </div>
      <t-pagination
        v-if="mode === 'pool'"
        v-model="page"
        :total="total"
        :page-size="20"
        :show-page-size="false"
        @current-change="load()" /></t-card
    ><FormDialog
      v-model:visible="visible"
      title="确认领取业务记录"
      :busy="saving"
      @confirm="confirm"
      ><p>{{ selected?.name }}</p>
      <t-textarea v-model="reason" :maxlength="500" placeholder="填写领取原因与后续跟进安排"
    /></FormDialog>
  </div>
</template>
<style scoped>
.lifecycle-filter {
  display: grid;
  grid-template-columns: 140px minmax(180px, 1fr) auto;
  gap: 12px;
  margin: 20px 0;
}
@media (max-width: 600px) {
  .lifecycle-filter {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
