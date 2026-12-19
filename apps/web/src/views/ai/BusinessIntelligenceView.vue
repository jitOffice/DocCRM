<script setup lang="ts">
import { toUserMessage } from '@/utils/user-message';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { aiApi, type BusinessSnapshot } from '@/services/ai';
import { presentBusinessMetrics } from '@/utils/display';

const router = useRouter();
const route = useRoute();
const kind = ref('customer');
const selectedId = ref('');
const selectedRecordName = ref('');
const serverOptions = ref<{ value: string; label: string }[]>([]);
const recordTotal = ref(0);
const snapshot = ref<BusinessSnapshot | null>(null);
const optionsLoading = ref(false);
const snapshotLoading = ref(false);
const analyzing = ref(false);
const optionsError = ref('');
const actionError = ref('');
const keywords = ref('');
const displayMetrics = computed(() =>
  presentBusinessMetrics(snapshot.value?.metrics ?? [], snapshot.value?.kind),
);
const names: Record<string, string> = {
  customer: '客户智能',
  lead: '线索质量',
  opportunity: '商机研判',
  quote: '报价分析',
  contract: '合同风险',
  payment: '回款与应收',
};
const options = Object.entries(names).map(([value, label]) => ({ value, label }));
const subjectNames: Record<string, string> = {
  customer: '客户',
  lead: '线索',
  opportunity: '商机',
  quote: '报价',
  contract: '合同',
  payment: '回款记录',
};
const selectedSubject = computed(() => subjectNames[kind.value] || '业务记录');
const question = computed(
  () =>
    ({
      customer:
        '结合当前客户资料、可见业务指标与文档，分析客户画像、价值、活跃度、健康风险和下一步跟进建议。',
      lead: '结合线索状态、来源和文档证据，分析线索质量、优先级依据和建议补充的信息。',
      opportunity:
        '结合商机阶段、金额、已登记概率和文档，分析推进风险、赢单条件及下一步行动。业务录入概率不能冒充 AI 预测。',
      quote: '根据报价金额、状态、有效期和相关文档，识别异常线索并给出需要人工核对的事项。',
      contract: '结合合同状态、签署资料、当前获授权财务指标及条款文档，分析履约、条款和回款风险。',
      payment: '根据应收日、计划金额、已收和未收金额及文档，分析逾期状况和下一步回款核对建议。',
    })[kind.value] || '分析当前业务记录与风险，并给出证据依据。',
);
const recordOptions = computed(() => {
  const items = [...serverOptions.value];
  if (
    selectedId.value &&
    selectedRecordName.value &&
    !items.some((item) => item.value === selectedId.value)
  )
    items.unshift({ value: selectedId.value, label: selectedRecordName.value });
  return items;
});
const recordEmptyText = computed(() => {
  if (optionsLoading.value) return '正在搜索…';
  if (optionsError.value) return optionsError.value;
  return '没有找到匹配的业务记录';
});
const displayError = computed(() => optionsError.value || actionError.value);
const showMoreHint = computed(
  () =>
    !optionsLoading.value &&
    !optionsError.value &&
    serverOptions.value.length > 0 &&
    recordTotal.value > serverOptions.value.length,
);

let optionSequence = 0;
let snapshotSequence = 0;
let searchTimer: ReturnType<typeof setTimeout> | undefined;
let composing = false;
let latestSearch = '';
let dispatcher: AbortController | null = null;
let disposed = false;

async function fetchRecordOptions(term: string) {
  const normalized = term.trim();
  latestSearch = normalized;
  const request = ++optionSequence;
  dispatcher?.abort();
  const controller = new AbortController();
  dispatcher = controller;
  optionsLoading.value = true;
  optionsError.value = '';
  serverOptions.value = [];
  recordTotal.value = 0;
  try {
    const result = await aiApi.businessOptions(kind.value, normalized, controller.signal);
    if (request !== optionSequence || disposed) return;
    serverOptions.value = result.items.map((item) => ({ value: item.id, label: item.name }));
    recordTotal.value = result.total;
  } catch (cause) {
    if (request !== optionSequence || disposed) return;
    optionsError.value = toUserMessage(cause, '业务记录加载失败');
    serverOptions.value = [];
    recordTotal.value = 0;
  } finally {
    if (request === optionSequence) optionsLoading.value = false;
  }
}
function scheduleSearch(term: string) {
  latestSearch = term;
  if (composing) return;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    void fetchRecordOptions(latestSearch);
  }, 250);
}
function onCompositionStart() {
  composing = true;
  clearTimeout(searchTimer);
}
function onCompositionEnd(event: CompositionEvent) {
  composing = false;
  const target = event.target as HTMLInputElement | null;
  scheduleSearch(typeof target?.value === 'string' ? target.value : latestSearch);
}
function onRecordSearch(value: string) {
  scheduleSearch(value ?? '');
}
function onRecordFocus() {
  void fetchRecordOptions('');
}
function clearSelection() {
  snapshotSequence++;
  selectedId.value = '';
  selectedRecordName.value = '';
  snapshot.value = null;
  actionError.value = '';
  snapshotLoading.value = false;
}
async function loadSnapshot(id: string) {
  if (!id) {
    clearSelection();
    return;
  }
  const request = ++snapshotSequence;
  snapshotLoading.value = true;
  actionError.value = '';
  snapshot.value = null;
  try {
    const result = await aiApi.businessSnapshot(kind.value, id);
    if (request !== snapshotSequence || disposed) return;
    snapshot.value = result;
    selectedRecordName.value = result.name;
    selectedId.value = result.id;
  } catch (cause) {
    if (request !== snapshotSequence || disposed) return;
    actionError.value = toUserMessage(cause, '业务指标加载失败');
  } finally {
    if (request === snapshotSequence) snapshotLoading.value = false;
  }
}
function onRecordChange(value: unknown) {
  const id = value === null || value === undefined ? '' : String(value);
  if (!id) {
    clearSelection();
    return;
  }
  if (id === selectedId.value && snapshot.value?.id === id) return;
  selectedId.value = id;
  void loadSnapshot(id);
}
function onKindChange() {
  clearTimeout(searchTimer);
  optionSequence++;
  snapshotSequence++;
  dispatcher?.abort();
  dispatcher = null;
  serverOptions.value = [];
  recordTotal.value = 0;
  optionsError.value = '';
  actionError.value = '';
  optionsLoading.value = false;
  snapshotLoading.value = false;
  selectedId.value = '';
  selectedRecordName.value = '';
  snapshot.value = null;
  latestSearch = '';
  composing = false;
  void fetchRecordOptions('');
}
async function analyze() {
  if (!snapshot.value) return;
  analyzing.value = true;
  actionError.value = '';
  try {
    const task = await aiApi.ask(question.value, undefined, {
      analysisType: kind.value,
      analysisId: snapshot.value.id,
      keywords: keywords.value || undefined,
    });
    await router.push({ path: '/ai', query: { conversationId: task.conversationId } });
  } catch (cause) {
    actionError.value = toUserMessage(cause, '分析任务提交失败');
  } finally {
    analyzing.value = false;
  }
}
onMounted(async () => {
  if (typeof route.query.kind === 'string' && names[route.query.kind])
    kind.value = route.query.kind;
  void fetchRecordOptions('');
  if (typeof route.query.recordId === 'string' && route.query.recordId)
    await loadSnapshot(route.query.recordId);
});
onBeforeUnmount(() => {
  disposed = true;
  optionSequence++;
  snapshotSequence++;
  clearTimeout(searchTimer);
  dispatcher?.abort();
});
</script>
<template>
  <div class="doccrm-page intelligence-page">
    <AppPageHeader
      title="业务智能"
      description="结合当前授权的 CRM 指标与资料进行分析，事实、计算、模型推断与建议分别展示。"
    />

    <t-alert v-if="displayError" theme="error" :message="displayError" />

    <t-card class="intelligence-filter-card" :bordered="false">
      <div class="intelligence-filter">
        <t-select
          v-model="kind"
          class="intelligence-kind-select"
          :options="options"
          aria-label="业务类型"
          @change="onKindChange"
        />
        <div
          class="intelligence-record-control"
          @compositionstart="onCompositionStart"
          @compositionend="onCompositionEnd"
        >
          <t-select
            :key="kind"
            v-model="selectedId"
            class="intelligence-record-select"
            :options="recordOptions"
            :loading="optionsLoading"
            filterable
            :filter="() => true"
            clearable
            :placeholder="`搜索或选择${selectedSubject}记录`"
            :empty="recordEmptyText"
            @focus="onRecordFocus"
            @search="onRecordSearch"
            @change="onRecordChange"
          />
        </div>
      </div>
      <p v-if="showMoreHint" class="intelligence-filter__hint">
        当前显示前 20 条授权记录，输入业务名称可检索全部授权范围内的记录。
      </p>
    </t-card>

    <t-card
      v-if="snapshot"
      class="intelligence-result-card"
      :bordered="false"
      :title="snapshot.name"
    >
      <t-alert theme="info" :message="snapshot.scopeNote" />
      <div class="crm-table-wrap">
        <t-table
          row-key="key"
          :data="displayMetrics"
          :columns="[
            { colKey: 'label', title: '指标与依据', minWidth: 240 },
            { colKey: 'value', title: '当前值', minWidth: 220 },
            { colKey: 'typeLabel', title: '信息性质', width: 120 },
          ]"
        >
          <template #typeLabel="{ row }">
            <t-tag :theme="row.typeLabel === '业务记录' ? 'primary' : 'success'" variant="light">
              {{ row.typeLabel }}
            </t-tag>
          </template>
        </t-table>
      </div>

      <div class="intelligence-action">
        <t-input
          v-model="keywords"
          clearable
          placeholder="补充文档关键词（可选）"
          :maxlength="200"
        />
        <t-button
          variant="outline"
          class="doccrm-ai-color"
          :loading="analyzing"
          @click="analyze"
        >
          结合文档生成分析
        </t-button>
      </div>
      <p class="intelligence-note">
        分析会保存到 AI 工作台，可查看证据、终止生成和确认后续任务；不会自动修改客户、报价、合同或财务数据。
      </p>
    </t-card>

    <t-card
      v-else-if="snapshotLoading"
      class="intelligence-result-card intelligence-empty-card"
      :bordered="false"
    >
      <div class="intelligence-empty" role="status">
        <span class="intelligence-empty__eyebrow">业务指标</span>
        <h3>正在加载业务指标…</h3>
      </div>
    </t-card>

    <t-card
      v-else-if="!actionError"
      class="intelligence-result-card intelligence-empty-card"
      :bordered="false"
    >
      <div class="intelligence-empty" role="status">
        <span class="intelligence-empty__eyebrow">开始分析</span>
        <h3>选择{{ selectedSubject }}，开始业务分析</h3>
        <p>
          点击右侧下拉框可查看当前账号有权访问的最近{{ selectedSubject }}记录，也可以直接输入名称检索。
        </p>
        <div class="intelligence-steps" aria-label="操作步骤">
          <div class="intelligence-step"><span>1</span><strong>选择业务类型</strong></div>
          <div class="intelligence-step"><span>2</span><strong>搜索或选择业务记录</strong></div>
          <div class="intelligence-step"><span>3</span><strong>查看业务指标与发起分析</strong></div>
        </div>
        <p class="intelligence-empty__hint">这里只会展示当前账号有权查看的业务记录。</p>
      </div>
    </t-card>
  </div>
</template>
<style scoped>
.intelligence-filter {
  display: grid;
  grid-template-columns: 160px minmax(0, 1fr);
  gap: 12px;
  align-items: center;
  padding: 16px;
  background: var(--crm-neutral-soft);
  border: 1px solid var(--td-border-level-1-color);
  border-radius: var(--crm-radius-control);
}
.intelligence-kind-select,
.intelligence-record-control,
.intelligence-record-select {
  width: 100%;
  min-width: 0;
}
.intelligence-filter__hint {
  margin: 8px 0 0;
  color: var(--td-text-color-secondary);
  font-size: var(--crm-font-caption);
  line-height: 1.6;
}
.intelligence-result-card {
  margin-top: 18px;
}
.intelligence-empty-card :deep(.t-card__body) {
  min-height: 176px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.intelligence-empty {
  width: 100%;
  padding: 20px 16px;
  text-align: center;
}
.intelligence-empty__eyebrow {
  display: inline-block;
  margin-bottom: 8px;
  color: var(--td-brand-color-7);
  font-size: var(--crm-font-caption);
  font-weight: 600;
  letter-spacing: 0.04em;
}
.intelligence-empty h3 {
  margin: 0;
  color: var(--td-text-color-primary);
  font-size: 18px;
  font-weight: 600;
  line-height: 1.5;
}
.intelligence-empty p {
  margin: 8px 0 0;
  color: var(--td-text-color-secondary);
  font-size: var(--crm-font-caption);
  line-height: 1.8;
}
.intelligence-steps {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px 14px;
  margin-top: 18px;
}
.intelligence-step {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  color: var(--td-text-color-primary);
  background: var(--crm-neutral-soft);
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 999px;
  font-size: var(--crm-font-caption);
}
.intelligence-step span {
  display: inline-flex;
  width: 20px;
  height: 20px;
  align-items: center;
  justify-content: center;
  color: #fff;
  background: var(--td-brand-color-6);
  border-radius: 50%;
  font-size: 12px;
  font-weight: 600;
}
.intelligence-empty__hint {
  margin-top: 14px !important;
}
.intelligence-action {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 20px;
  padding: 16px;
  background: var(--crm-ai-soft);
  border: 1px solid #ffe8c9;
  border-radius: var(--crm-radius-control);
}
.intelligence-action .t-input__wrap {
  max-width: 400px;
}
.intelligence-note {
  font-size: var(--crm-font-caption);
  color: var(--td-text-color-secondary);
  line-height: 1.8;
}
@media (max-width: 900px) {
  .intelligence-filter {
    grid-template-columns: 140px minmax(0, 1fr);
  }
}
@media (max-width: 600px) {
  .intelligence-filter {
    grid-template-columns: minmax(0, 1fr);
  }
  .intelligence-action {
    flex-direction: column;
  }
  .intelligence-steps {
    align-items: stretch;
    flex-direction: column;
  }
  .intelligence-step {
    justify-content: center;
  }
}
</style>
