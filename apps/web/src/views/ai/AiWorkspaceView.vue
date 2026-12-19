<script setup lang="ts">
import { toUserMessage } from '@/utils/user-message';
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { DialogPlugin, MessagePlugin } from 'tdesign-vue-next';
import { useRoute, useRouter } from 'vue-router';
import {
  aiApi,
  AI_ERROR_LABELS,
  type AiRun,
  type AiDraft,
  type AiEvidence,
  type BusinessSnapshot,
  type AiTaskSuggestion,
} from '@/services/ai';
import { localDocumentsApi } from '@/services/local-documents';
import { DOCUMENT_CATEGORY_LABELS } from '@/services/documents';
import FormDialog from '@/components/crm/FormDialog.vue';
import AiPersonalSettingsDrawer from '@/components/ai/AiPersonalSettingsDrawer.vue';
import { buildAiEvidencePresentation, normalizeAiAnswerReferences } from '@/utils/ai-evidence';
import {
  humanizeAiSectionTitle,
  humanizeAiText,
  presentAiBusinessMetrics,
} from '@/utils/ai-presentation';
const router = useRouter();
const route = useRoute();
const conversations = ref<{ id: string; title: string; createdAt: string }[]>([]);
const conversationId = ref('');
const runs = ref<AiRun[]>([]);
const messagesEl = ref<HTMLElement | null>(null);
watch(
  () => {
    const latest = runs.value.at(-1);
    return latest
      ? [latest.id, latest.status, latest.steps.length, latest.answer.length].join(':')
      : '';
  },
  async () => {
    await nextTick();
    if (messagesEl.value) messagesEl.value.scrollTop = messagesEl.value.scrollHeight;
  },
);
const historyPage = ref(1);
const historyTotal = ref(0);
const selected = ref('');
const question = ref('');
const keywords = ref('');
const category = ref('');
const analysisType = ref('customer');
const analysisId = ref('');
const businessSearch = ref('');
const lastBusinessSearch = ref('');
const businessLoading = ref(false);
const businessOptions = ref<{ value: string; label: string }[]>([]);
const businessSearchSequence = ref(0);
const analysisTypes = [
  { value: 'customer', label: '客户' },
  { value: 'lead', label: '线索' },
  { value: 'opportunity', label: '商机' },
  { value: 'contract', label: '合同' },
  { value: 'quote', label: '报价' },
  { value: 'payment', label: '应收计划' },
];
const selectedAnalysisLabel = computed(
  () => businessOptions.value.find((item) => item.value === analysisId.value)?.label || '',
);
const submitting = ref(false);
const regeneratingId = ref('');
const error = ref('');
const loading = ref(false);
const model = ref('');
const modelReady = ref(false);
const settingsDrawerVisible = ref(false);
const tools = ref<{ name: string; label: string }[]>([]);
const drafts = ref<AiDraft[]>([]);
const legacyDraftRunIds = ref<Set<string>>(new Set());
const run = computed(() => runs.value.find((row) => row.id === selected.value) || null);
const running = computed(() => !!run.value && ['QUEUED', 'RUNNING'].includes(run.value.status));
const statusLabels = {
  QUEUED: '等待处理',
  RUNNING: '正在处理',
  COMPLETED: '已完成',
  CANCELLED: '已终止',
  FAILED: '处理失败',
};
const categories = Object.entries(DOCUMENT_CATEGORY_LABELS).map(([value, label]) => ({
  value,
  label,
}));
function evidencePresentationFor(row: AiRun) {
  return buildAiEvidencePresentation(row.evidence);
}
function answerFor(row: AiRun) {
  const presentation = evidencePresentationFor(row);
  return humanizeAiText(normalizeAiAnswerReferences(row.answer, presentation.referenceMap));
}
function evidenceSummaryFor(row: AiRun) {
  return evidencePresentationFor(row).groups.length + ' 份资料';
}
function sectionsFor(row: AiRun) {
  const answer = answerFor(row);
  if (!row.verified || !answer.startsWith('###')) return [];
  return answer
    .split(/^###\s+/m)
    .filter(Boolean)
    .map((part) => {
      const split = part.indexOf('\n');
      return {
        title: humanizeAiSectionTitle(split < 0 ? part : part.slice(0, split)),
        text: split < 0 ? '' : humanizeAiText(part.slice(split + 1).trim()),
      };
    });
}
function copyableAnswerFor(row: AiRun) {
  const sections = sectionsFor(row);
  return sections.length
    ? sections.map((section) => `### ${section.title}\n${section.text}`).join('\n\n')
    : answerFor(row);
}
function isLatestRun(row: AiRun) {
  return runs.value.at(-1)?.id === row.id;
}
function isFinishedRun(row: AiRun) {
  return ['COMPLETED', 'FAILED', 'CANCELLED'].includes(row.status);
}
function hasDraftFor(row: AiRun) {
  return row.id === selected.value && drafts.value.length > 0;
}
async function copyAnswer(row: AiRun) {
  const text = copyableAnswerFor(row).trim();
  if (!text) return;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      try {
        area.select();
        if (!document.execCommand?.('copy')) throw new Error('copy failed');
      } finally {
        area.remove();
      }
    }
    MessagePlugin.success('已复制回答内容');
  } catch {
    MessagePlugin.error('复制失败，请手动选择文本复制');
  }
}
const conversationGroups = computed(() => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const groups: { label: string; items: typeof conversations.value }[] = [];
  for (const item of conversations.value) {
    const created = new Date(item.createdAt);
    const day = new Date(created);
    day.setHours(0, 0, 0, 0);
    const label =
      day.getTime() === today.getTime()
        ? '今天'
        : day.getTime() === yesterday.getTime()
          ? '昨天'
          : '更早';
    let group = groups.find((entry) => entry.label === label);
    if (!group) {
      group = { label, items: [] };
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
});
let generation = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let disposed = false;
function stopPolling() {
  clearTimeout(timer);
  generation++;
}
async function loadConversations() {
  const result = await aiApi.conversations();
  if (!disposed) conversations.value = result.items;
}
async function refreshAvailability() {
  const status = await aiApi.availability();
  modelReady.value = status.ready;
  model.value = status.model || '';
}
function openAiSettings() {
  settingsDrawerVisible.value = true;
}
function closeAiSettings() {
  settingsDrawerVisible.value = false;
  if (route.query.settings === '1') {
    const query = { ...route.query };
    delete query.settings;
    void router.replace({ query });
  }
}
watch(
  () => route.query.settings,
  (value) => {
    if (value === '1') settingsDrawerVisible.value = true;
  },
  { immediate: true },
);
async function loadHistory(id: string, page = 1) {
  stopPolling();
  regeneratingId.value = '';
  const request = generation;
  conversationId.value = id;
  historyPage.value = page;
  loading.value = true;
  error.value = '';
  drafts.value = [];
  legacyDraftRunIds.value = new Set();
  try {
    const result = await aiApi.runs(id, page);
    if (request !== generation || disposed) return;
    runs.value = result.items;
    historyTotal.value = result.total;
    const requestedRun = typeof route.query.runId === 'string' ? route.query.runId : '';
    selected.value =
      result.items.find((item) => item.id === requestedRun)?.id || result.items.at(-1)?.id || '';
    if (run.value) await selectRun(run.value.id);
    void loadLegacyDraftIndicators(result.items, generation);
  } catch (cause) {
    if (request === generation) error.value = toUserMessage(cause, '会话加载失败');
  } finally {
    if (request === generation) loading.value = false;
  }
}
async function loadLegacyDraftIndicators(rows: AiRun[], request: number) {
  const settled = await Promise.allSettled(
    rows
      .filter((row) => row.status === 'COMPLETED' && !row.accessRestricted)
      .map(async (row) => ({ id: row.id, result: await aiApi.drafts(row.id) })),
  );
  if (request !== generation || disposed) return;
  const ids = new Set<string>();
  for (const item of settled)
    if (item.status === 'fulfilled' && item.value.result.items.length) ids.add(item.value.id);
  legacyDraftRunIds.value = ids;
}
async function selectRun(id: string) {
  stopPolling();
  regeneratingId.value = '';
  selected.value = id;
  drafts.value = [];
  const request = generation;
  if (!run.value) return;
  if (run.value.accessRestricted) return;
  if (['QUEUED', 'RUNNING'].includes(run.value.status)) schedulePoll(id, request);
  else
    try {
      const result = await aiApi.drafts(id);
      if (request === generation) drafts.value = result.items;
    } catch {
      /* HTTP feedback */
    }
}
function schedulePoll(id: string, request: number) {
  timer = setTimeout(async () => {
    if (request !== generation || disposed) return;
    try {
      const latest = await aiApi.run(id);
      if (request !== generation || disposed) return;
      const index = runs.value.findIndex((row) => row.id === id);
      if (index >= 0) runs.value[index] = latest;
      if (['QUEUED', 'RUNNING'].includes(latest.status)) schedulePoll(id, request);
      else if (!latest.accessRestricted) {
        drafts.value = (await aiApi.drafts(id)).items;
      }
    } catch (cause) {
      if (request === generation) error.value = toUserMessage(cause, '任务状态获取失败');
    }
  }, 700);
}
function newConversation() {
  stopPolling();
  regeneratingId.value = '';
  conversationId.value = '';
  runs.value = [];
  selected.value = '';
  drafts.value = [];
  legacyDraftRunIds.value = new Set();
  historyTotal.value = 0;
  error.value = '';
}
function usePrompt(prompt: string) {
  question.value = prompt;
}

let businessSearchTimer: ReturnType<typeof setTimeout> | undefined;

watch(analysisType, () => {
  clearTimeout(businessSearchTimer);
  businessSearchSequence.value++;
  businessLoading.value = false;
  analysisId.value = '';
  businessSearch.value = '';
  lastBusinessSearch.value = '';
  businessOptions.value = [];
});

function searchBusinessOptions(searchTerm = businessSearch.value) {
  businessSearch.value = searchTerm;
  const normalized = searchTerm.trim();
  if (normalized && normalized !== lastBusinessSearch.value) analysisId.value = '';
  lastBusinessSearch.value = normalized;
  const request = ++businessSearchSequence.value;
  clearTimeout(businessSearchTimer);
  businessLoading.value = true;
  businessSearchTimer = setTimeout(async () => {
    try {
      const result = await aiApi.businessOptions(analysisType.value, normalized);
      if (request !== businessSearchSequence.value || disposed) return;
      businessOptions.value = result.items.map((item) => ({ value: item.id, label: item.name }));
    } catch (cause) {
      if (request === businessSearchSequence.value)
        error.value = toUserMessage(cause, '业务对象检索失败，请检查当前账号的数据权限');
    } finally {
      if (request === businessSearchSequence.value) businessLoading.value = false;
    }
  }, 220);
}

/**
 * TDesign Textarea does not emit a native KeyboardEvent as its first
 * keydown argument. Its contract is (value, { e }), so handle the native
 * event explicitly and ignore Enter while an IME is choosing a candidate.
 */
function handleQuestionKeydown(_value: string | number, context: { e: KeyboardEvent }) {
  const event = context.e;
  if (
    event.key !== 'Enter' ||
    event.shiftKey ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.isComposing ||
    event.keyCode === 229
  ) {
    return;
  }
  event.preventDefault();
  void ask();
}

async function ask() {
  if (question.value.trim().length < 2) {
    error.value = '请输入至少两个字符的问题';
    return;
  }
  submitting.value = true;
  error.value = '';
  try {
    const created = await aiApi.ask(question.value.trim(), conversationId.value || undefined, {
      keywords: keywords.value || undefined,
      category: category.value || undefined,
      ...(analysisId.value
        ? { analysisType: analysisType.value, analysisId: analysisId.value }
        : {}),
    });
    conversationId.value = created.conversationId;
    runs.value.push(created);
    selected.value = created.id;
    question.value = '';
    await loadConversations();
    await selectRun(created.id);
  } catch (cause) {
    error.value = toUserMessage(cause, '提交失败');
  } finally {
    submitting.value = false;
  }
}
async function regenerateAnswer(row: AiRun) {
  if (
    !isLatestRun(row) ||
    !isFinishedRun(row) ||
    row.accessRestricted ||
    submitting.value ||
    regeneratingId.value
  )
    return;
  if (hasDraftFor(row)) {
    error.value = '该回答已有任务草稿记录，暂不能重新生成；请新建对话继续提问';
    return;
  }
  stopPolling();
  const request = generation;
  const previousDrafts = drafts.value;
  regeneratingId.value = row.id;
  selected.value = row.id;
  drafts.value = [];
  error.value = '';
  try {
    const updated = await aiApi.regenerate(row.id);
    if (request !== generation || disposed) return;
    const index = runs.value.findIndex((item) => item.id === updated.id);
    if (index >= 0) runs.value[index] = updated;
    if (['QUEUED', 'RUNNING'].includes(updated.status)) {
      schedulePoll(updated.id, request);
    } else if (!updated.accessRestricted) {
      drafts.value = (await aiApi.drafts(updated.id)).items;
    }
  } catch (cause) {
    if (request === generation) {
      drafts.value = previousDrafts;
      error.value = toUserMessage(cause, '重新生成失败，请稍后重试');
    }
  } finally {
    if (regeneratingId.value === row.id) regeneratingId.value = '';
  }
}
async function cancel() {
  if (!run.value) return;
  try {
    const result = await aiApi.cancel(run.value.id);
    const index = runs.value.findIndex((row) => row.id === result.id);
    if (index >= 0) runs.value[index] = result;
    stopPolling();
  } catch {
    /* HTTP feedback */
  }
}
const sourceVisible = ref(false);
const sourceLoading = ref(false);
const sourceError = ref('');
const source = ref<Awaited<ReturnType<typeof localDocumentsApi.chunks>> | null>(null);
const businessSource = ref<AiEvidence['snapshot']>(undefined);
const sourceOrdinal = ref(0);
function businessMetricsFor(snapshot: BusinessSnapshot) {
  return presentAiBusinessMetrics(snapshot.metrics, snapshot.kind);
}
async function showSource(evidence: AiEvidence) {
  sourceVisible.value = true;
  sourceLoading.value = true;
  sourceError.value = '';
  source.value = null;
  businessSource.value = undefined;
  sourceOrdinal.value = evidence.ordinal;
  if (evidence.sourceType === 'business' && evidence.snapshot) {
    businessSource.value = evidence.snapshot;
    sourceLoading.value = false;
    return;
  }
  try {
    source.value = await localDocumentsApi.chunks(
      evidence.documentId,
      Math.floor(evidence.ordinal / 20) + 1,
    );
  } catch (cause) {
    sourceError.value = toUserMessage(cause, '原文获取失败');
  } finally {
    sourceLoading.value = false;
  }
}
const draftVisible = ref(false);
const draftSaving = ref(false);
const draftError = ref('');
const task = reactive({ name: '', dueAt: '', priority: 'MEDIUM', customerId: '', description: '' });
const suggestion = ref<AiTaskSuggestion | null>(null);
const suggestionLoading = ref(false);
const suggestionError = ref('');
const suggestionId = ref('');
const aiSuccessVisible = ref(false);
const AI_SUCCESS_VISIBLE_MS = 3000;
let aiSuccessTimer: ReturnType<typeof setTimeout> | undefined;
const similarAcknowledged = ref(false);
let suggestionGeneration = 0;
let taskRequestKey = '';
function clearAiSuccessTimer() {
  if (aiSuccessTimer !== undefined) {
    clearTimeout(aiSuccessTimer);
    aiSuccessTimer = undefined;
  }
}
function hideAiSuccess() {
  clearAiSuccessTimer();
  aiSuccessVisible.value = false;
}
function revealAiSuccess() {
  clearAiSuccessTimer();
  aiSuccessVisible.value = true;
  aiSuccessTimer = setTimeout(() => {
    aiSuccessTimer = undefined;
    aiSuccessVisible.value = false;
  }, AI_SUCCESS_VISIBLE_MS);
}
watch(draftVisible, (visible) => {
  if (!visible) hideAiSuccess();
});
const customerOptions = computed(() => {
  const options = new Map<string, string>();
  for (const item of run.value?.evidence || [])
    if (item.businessType === 'customer' && item.businessId)
      options.set(item.businessId, item.name);
  if (suggestion.value?.customerId && suggestion.value.customerName)
    options.set(suggestion.value.customerId, suggestion.value.customerName);
  return [...options.entries()].map(([value, label]) => ({ value, label }));
});
const similarTasks = computed(() => suggestion.value?.similarTasks || []);
function localDateTime(value: Date) {
  const pad = (input: number) => String(input).padStart(2, '0');
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())} ${pad(
    value.getHours(),
  )}:${pad(value.getMinutes())}:00`;
}
function defaultTaskDueAt() {
  const due = new Date(Date.now() + 86400000);
  due.setHours(18, 0, 0, 0);
  return localDateTime(due);
}
function newTaskRequestKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
    return crypto.randomUUID();
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
}
function openDraft() {
  const filters = run.value?.filters;
  const analyzedCustomerId =
    filters?.analysisType === 'customer' && typeof filters.analysisId === 'string'
      ? filters.analysisId
      : '';
  const customer =
    customerOptions.value.find((option) => option.value === analyzedCustomerId) ||
    (customerOptions.value.length === 1 ? customerOptions.value[0] : undefined);
  task.name = customer ? '跟进' + customer.label : '跟进文档分析建议';
  task.dueAt = defaultTaskDueAt();
  task.priority = 'MEDIUM';
  task.customerId = customer?.value || '';
  task.description = '';
  suggestion.value = null;
  suggestionError.value = '';
  suggestionId.value = '';
  similarAcknowledged.value = false;
  taskRequestKey = newTaskRequestKey();
  draftError.value = '';
  hideAiSuccess();
  draftVisible.value = true;
  void loadTaskSuggestion();
}
async function loadTaskSuggestion() {
  if (!run.value) return;
  const sequence = ++suggestionGeneration;
  hideAiSuccess();
  suggestionLoading.value = true;
  suggestionError.value = '';
  try {
    const result = await aiApi.suggestTask(run.value.id);
    if (sequence !== suggestionGeneration || !draftVisible.value) return;
    suggestion.value = result;
    suggestionId.value = result.suggestionId;
    task.name = result.name;
    task.priority = result.priority;
    if (result.customerId) task.customerId = result.customerId;
    task.description = result.description;
    revealAiSuccess();
  } catch (cause) {
    if (sequence !== suggestionGeneration || !draftVisible.value) return;
    hideAiSuccess();
    suggestionError.value = toUserMessage(
      cause,
      'AI 暂时无法生成任务建议，请手动填写任务内容；该任务不会被标记为已采用 AI 建议。',
    );
  } finally {
    if (sequence === suggestionGeneration) suggestionLoading.value = false;
  }
}
function openSimilarTask(taskId: string) {
  void router.push({ path: '/crm/tasks', query: { recordId: taskId } });
}
async function saveTask() {
  if (!run.value || draftSaving.value) return;
  if (similarTasks.value.length && !similarAcknowledged.value) {
    const dialog = DialogPlugin.confirm({
      header: '发现相似的待处理任务',
      body: '该客户已有类似的待处理任务，是否查看已有任务？',
      confirmBtn: '查看已有任务',
      cancelBtn: '继续创建',
      onCancel: () => {
        similarAcknowledged.value = true;
        dialog.destroy();
        void saveTask();
      },
      onConfirm: () => {
        dialog.destroy();
        openSimilarTask(similarTasks.value[0].id);
      },
    });
    return;
  }
  await createTask();
}
async function createTask() {
  if (!run.value || draftSaving.value) return;
  draftSaving.value = true;
  draftError.value = '';
  try {
    const due = new Date(task.dueAt.replace(' ', 'T'));
    if (!task.name.trim()) throw new Error('请填写任务名称');
    if (!Number.isFinite(due.getTime())) throw new Error('请选择有效的截止时间');
    const created = await aiApi.createTask(run.value.id, {
      requestKey: taskRequestKey,
      ...(suggestionId.value ? { suggestionId: suggestionId.value } : {}),
      name: task.name.trim(),
      dueAt: due.toISOString(),
      priority: task.priority,
      customerId: task.customerId || undefined,
      description: task.description.trim() || undefined,
    });
    draftVisible.value = false;
    MessagePlugin.success('任务创建成功，正在前往任务管理');
    await router.push({ path: '/crm/tasks', query: { recordId: created.taskId } });
  } catch (cause) {
    draftError.value = toUserMessage(cause, '任务创建失败，请核对信息后重试');
  } finally {
    draftSaving.value = false;
  }
}
function confirmDraft(row: AiDraft) {
  const dialog = DialogPlugin.confirm({
    header: '确认创建正式任务',
    body: '确认后将按当前账号权限创建 CRM 任务，名称与截止时间以当前草稿为准。',
    confirmBtn: '确认创建',
    cancelBtn: '取消',
    onCancel: () => dialog.destroy(),
    onConfirm: async () => {
      try {
        const updated = await aiApi.confirmDraft(row);
        drafts.value = drafts.value.map((item) => (item.id === row.id ? updated : item));
        dialog.destroy();
        MessagePlugin.success('正式任务已创建');
      } catch {
        /* HTTP feedback */
      }
    },
  });
}
async function rejectDraft(row: AiDraft) {
  try {
    const result = await aiApi.rejectDraft(row.id);
    drafts.value = drafts.value.map((item) => (item.id === row.id ? result : item));
  } catch {
    /* HTTP feedback */
  }
}
onMounted(async () => {
  loading.value = true;
  try {
    await Promise.all([refreshAvailability(), loadConversations()]);
    tools.value = await aiApi.tools();
    const requested =
      typeof route.query.conversationId === 'string'
        ? route.query.conversationId
        : conversations.value[0]?.id;
    if (requested) await loadHistory(requested);
  } catch (cause) {
    error.value = toUserMessage(cause, 'AI 工作台加载失败');
  } finally {
    loading.value = false;
  }
});
onBeforeUnmount(() => {
  disposed = true;
  suggestionGeneration++;
  hideAiSuccess();
  clearTimeout(businessSearchTimer);
  stopPolling();
});
</script>
<template>
  <div class="doccrm-page ai-workspace">
    <AppPageHeader
      title="AI 工作台"
      description="从已授权的业务资料查找证据、分析问题，并核对建议后再采取行动。"
      ><template #actions
        ><t-space>
          <t-button v-if="!modelReady" @click="openAiSettings"> 配置 AI 模型 </t-button>
          <t-button v-else variant="outline" @click="openAiSettings"> 模型设置 </t-button>
        </t-space></template
      ></AppPageHeader
    >
    <div class="ai-layout">
      <aside class="ai-history">
        <div class="ai-history__head">
          <strong>会话历史</strong>
          <t-button block variant="outline" @click="newConversation">＋ 新建对话</t-button>
        </div>
        <t-loading v-if="loading && !conversations.length" />
        <div v-for="group in conversationGroups" :key="group.label" class="ai-history__group">
          <span class="ai-history__group-title">{{ group.label }}</span>
          <button
            v-for="item in group.items"
            :key="item.id"
            type="button"
            class="ai-history-item"
            :class="{ 'is-active': conversationId === item.id }"
            @click="loadHistory(item.id)"
          >
            <span>{{ item.title || '新对话' }}</span>
            <small>{{
              new Date(item.createdAt).toLocaleTimeString('zh-CN', {
                hour: '2-digit',
                minute: '2-digit',
              })
            }}</small>
          </button>
        </div>
        <div v-if="!loading && !conversations.length" class="ai-history__empty">
          暂无历史会话，开始一次新对话吧
        </div>
      </aside>

      <main class="ai-main">
        <t-alert v-if="error" theme="error" :message="error" />
        <section class="ai-chat-shell">
          <header class="ai-chat-header">
            <div class="ai-chat-header__model">
              <span class="ai-model__indicator" :class="{ 'is-ready': modelReady }"></span>
              <div>
                <strong>{{ modelReady ? '当前模型' : 'AI 模型尚未配置' }}</strong>
                <small>{{ modelReady ? model : '请先配置 DeepSeek、Kimi 或通义千问' }}</small>
              </div>
            </div>
            <div class="ai-chat-header__actions">
              <t-button size="small" variant="text" @click="refreshAvailability">刷新状态</t-button>
            </div>
          </header>

          <div class="ai-messages" ref="messagesEl">
            <section v-if="!runs.length" class="ai-welcome">
              <div class="ai-welcome__avatar">AI</div>
              <h2>你好，有什么可以帮你？</h2>
              <p>
                我可以检索你有权访问的客户、商机、合同、交付、工单和文档，提供有证据依据的分析。
              </p>
              <div class="ai-welcome__prompts">
                <button
                  type="button"
                  @click="usePrompt('请梳理当前客户的跟进情况，并列出下一步待办。')"
                >
                  客户跟进与下一步待办 <span>→</span>
                </button>
                <button
                  type="button"
                  @click="usePrompt('分析当前商机的阶段、主要风险和预计回款节点。')"
                >
                  商机阶段与回款风险 <span>→</span>
                </button>
                <button
                  type="button"
                  @click="usePrompt('根据我有权访问的合同和回款资料，整理付款节点与逾期风险。')"
                >
                  合同付款与逾期风险 <span>→</span>
                </button>
              </div>
            </section>

            <div v-else class="ai-message-list">
              <article v-for="row in runs" :key="row.id" class="ai-turn">
                <div class="ai-user-message">
                  <span class="ai-user-message__avatar">我</span>
                  <div class="ai-user-message__bubble">{{ row.question }}</div>
                </div>

                <div class="ai-assistant-message">
                  <div class="ai-assistant-avatar">AI</div>
                  <div class="ai-assistant-content">
                    <div class="ai-assistant-heading">
                      <strong>DocCRM AI 助手</strong>
                      <t-tag
                        size="small"
                        :theme="
                          row.status === 'FAILED'
                            ? 'danger'
                            : row.status === 'COMPLETED'
                              ? 'success'
                              : 'primary'
                        "
                        variant="light"
                        >{{ statusLabels[row.status] }}</t-tag
                      >
                    </div>

                    <p v-if="row.retrievalMs !== null" class="ai-run-meta">
                      已检索相关资料 · 用时 {{ row.retrievalMs }} 毫秒
                    </p>

                    <details
                      class="ai-process"
                      :open="
                        row.status === 'QUEUED' || row.status === 'RUNNING' || row.id === selected
                      "
                    >
                      <summary>
                        <span class="ai-process__summary-title">AI 检索与分析过程</span>
                        <span class="ai-process__summary-meta"
                          >{{ row.steps.length }} 个执行步骤 ·
                          {{
                            row.status === 'COMPLETED'
                              ? '已完成'
                              : row.status === 'FAILED'
                                ? '执行异常'
                                : '实时更新中'
                          }}</span
                        >
                      </summary>
                      <div class="ai-steps">
                        <div v-if="!row.steps.length" class="ai-steps__waiting">
                          {{
                            row.status === 'QUEUED' || row.status === 'RUNNING'
                              ? '正在等待执行阶段返回…'
                              : '本次任务没有返回可展示的过程记录。'
                          }}
                        </div>
                        <div v-for="(step, index) in row.steps" :key="index" class="ai-step">
                          <span class="ai-step__index">{{
                            String(index + 1).padStart(2, '0')
                          }}</span>
                          <t-tag
                            size="small"
                            :theme="
                              step.status === 'SUCCESS'
                                ? 'success'
                                : step.status === 'FAILED'
                                  ? 'danger'
                                  : 'primary'
                            "
                            variant="light"
                            >{{
                              step.status === 'SUCCESS'
                                ? '完成'
                                : step.status === 'FAILED'
                                  ? '失败'
                                  : step.status === 'RUNNING'
                                    ? '执行中'
                                    : '等待中'
                            }}</t-tag
                          >
                          <span class="ai-step__label">{{ step.label }}</span>
                          <small v-if="step.durationMs !== undefined"
                            >{{ step.durationMs }} 毫秒</small
                          >
                          <small v-if="step.count !== undefined">{{ step.count }} 条</small>
                        </div>
                      </div>
                    </details>

                    <t-alert
                      v-if="row.accessRestricted"
                      theme="warning"
                      message="该任务引用的资料权限已经变化，分析正文和来源已隐藏。"
                    />
                    <t-alert
                      v-else-if="row.errorCode"
                      :theme="row.status === 'CANCELLED' ? 'info' : 'warning'"
                      :message="
                        AI_ERROR_LABELS[row.errorCode] || '任务未完成，请检查模型配置后重新提交'
                      "
                    />

                    <div
                      v-if="
                        row.answer &&
                        !row.accessRestricted &&
                        ['COMPLETED', 'FAILED', 'CANCELLED'].includes(row.status)
                      "
                      class="ai-answer-card"
                    >
                      <div class="ai-answer-card__title">
                        <strong>分析结果</strong>
                        <t-tag
                          v-if="row.verified && row.evidence.length"
                          theme="success"
                          variant="light"
                          size="small"
                          >资料来源已核对</t-tag
                        >
                        <t-tag
                          v-else-if="row.evidence.length"
                          theme="warning"
                          variant="light"
                          size="small"
                          >来源待核对</t-tag
                        >
                      </div>
                      <t-alert
                        v-if="!row.verified && row.evidence.length"
                        theme="warning"
                        message="部分回答尚未与资料来源核对，请以原始资料为准。"
                      />
                      <section
                        v-for="section in sectionsFor(row)"
                        :key="section.title"
                        class="ai-section"
                      >
                        <h3>{{ section.title }}</h3>
                        <p class="ai-answer">{{ section.text }}</p>
                      </section>
                      <p v-if="!sectionsFor(row).length" class="ai-answer">{{ answerFor(row) }}</p>
                      <t-button
                        v-if="
                          row.id === selected &&
                          row.status === 'COMPLETED' &&
                          row.verified &&
                          row.evidence.length &&
                          tools.some((tool) => tool.name === 'tasks.draft')
                        "
                        size="small"
                        variant="outline"
                        @click="openDraft"
                        >生成跟进任务</t-button
                      >
                      <t-button
                        v-if="row.id !== selected && legacyDraftRunIds.has(row.id)"
                        size="small"
                        variant="text"
                        @click="selectRun(row.id)"
                        >查看历史待确认草稿</t-button
                      >
                      <div class="ai-answer-actions" aria-label="回答操作">
                        <button
                          type="button"
                          class="ai-answer-action"
                          title="复制回答"
                          aria-label="复制回答"
                          @click="copyAnswer(row)"
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="1.8"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            aria-hidden="true"
                          >
                            <rect x="9" y="9" width="11" height="11" rx="2" />
                            <path d="M5 15V6a2 2 0 0 1 2-2h9" />
                          </svg>
                        </button>
                        <button
                          v-if="isLatestRun(row)"
                          type="button"
                          class="ai-answer-action"
                          :class="{ 'is-loading': regeneratingId === row.id }"
                          :disabled="submitting || !!regeneratingId || hasDraftFor(row)"
                          :title="
                            hasDraftFor(row) ? '该回答已有任务草稿记录，暂不能重新生成' : '重新说'
                          "
                          aria-label="重新说"
                          @click="regenerateAnswer(row)"
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="1.8"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M20 11a8 8 0 1 0-2.3 5.7" />
                            <path d="M20 5v6h-6" />
                          </svg>
                        </button>
                      </div>
                    </div>
                    <div
                      v-else-if="
                        !row.accessRestricted &&
                        (row.status === 'QUEUED' || row.status === 'RUNNING')
                      "
                      class="ai-generating"
                    >
                      <span class="ai-generating__dot"></span>
                      正在根据授权资料检索并整理分析结果…
                    </div>
                    <div
                      v-else-if="!row.accessRestricted && isLatestRun(row) && isFinishedRun(row)"
                      class="ai-answer-actions"
                      aria-label="回答操作"
                    >
                      <button
                        type="button"
                        class="ai-answer-action"
                        :class="{ 'is-loading': regeneratingId === row.id }"
                        :disabled="submitting || !!regeneratingId || hasDraftFor(row)"
                        :title="
                          hasDraftFor(row) ? '该回答已有任务草稿记录，暂不能重新生成' : '重新说'
                        "
                        aria-label="重新说"
                        @click="regenerateAnswer(row)"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="1.8"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M20 11a8 8 0 1 0-2.3 5.7" />
                          <path d="M20 5v6h-6" />
                        </svg>
                      </button>
                    </div>

                    <section
                      v-if="
                        row.status === 'COMPLETED' &&
                        !row.accessRestricted &&
                        evidencePresentationFor(row).groups.length
                      "
                      class="ai-evidence-panel"
                    >
                      <div class="ai-evidence-panel__heading">
                        <strong>证据来源</strong>
                        <span>{{ evidenceSummaryFor(row) }}</span>
                      </div>
                      <div class="ai-evidence">
                        <article
                          v-for="group in evidencePresentationFor(row).groups"
                          :key="group.key"
                          class="ai-evidence-item"
                        >
                          <div class="ai-evidence-item__title">
                            <strong>{{ group.name }}</strong>
                            <t-tag
                              v-if="group.sourceType !== 'business'"
                              variant="light"
                              size="small"
                            >
                              文档版本 {{ group.version }}
                            </t-tag>
                          </div>
                          <div class="ai-evidence-item__action">
                            <t-button
                              variant="text"
                              size="small"
                              @click="showSource(group.items[0])"
                            >
                              {{
                                group.sourceType === 'business' ? '查看业务资料 →' : '查看原文 →'
                              }}
                            </t-button>
                          </div>
                        </article>
                      </div>
                    </section>

                    <details v-if="row.id === selected && drafts.length" class="ai-drafts-panel">
                      <summary>
                        <strong>历史待确认草稿</strong>
                        <span>旧版流程保存的草稿仍可在此处理</span>
                      </summary>
                      <article v-for="draft in drafts" :key="draft.id" class="ai-draft">
                        <strong>{{ draft.payload.name }}</strong>
                        <p class="ai-secondary">
                          截止 {{ new Date(draft.payload.dueAt).toLocaleString('zh-CN') }} ·
                          {{
                            draft.status === 'PENDING'
                              ? '待人工确认'
                              : draft.status === 'CONFIRMED'
                                ? '已创建正式任务'
                                : '已拒绝'
                          }}
                        </p>
                        <t-space v-if="draft.status === 'PENDING'">
                          <t-button size="small" @click="confirmDraft(draft)">确认创建</t-button>
                          <t-button size="small" variant="outline" @click="rejectDraft(draft)"
                            >拒绝草稿</t-button
                          >
                        </t-space>
                        <t-button
                          v-else-if="draft.resultId"
                          variant="text"
                          size="small"
                          @click="router.push('/crm/tasks')"
                          >查看任务中心</t-button
                        >
                      </article>
                    </details>
                  </div>
                </div>
              </article>
            </div>
          </div>

          <footer class="ai-chat-composer">
            <details class="ai-filter-panel">
              <summary>
                <strong>检索选项</strong>
                <span>分析对象、关键词、文档类型（可选）</span>
                <em v-if="selectedAnalysisLabel" class="ai-filter-panel__badge">
                  已选：{{ selectedAnalysisLabel }}
                </em>
              </summary>
              <section class="ai-analysis-selector" aria-label="分析对象">
                <div class="ai-analysis-selector__heading">
                  <strong>分析对象</strong>
                  <span>可选，指定后分析会聚焦于该业务记录</span>
                </div>
                <div class="ai-analysis-selector__controls">
                  <t-select
                    v-model="analysisType"
                    class="ai-analysis-selector__type"
                    :options="analysisTypes"
                    placeholder="选择业务类型"
                  />
                  <t-select
                    v-model="analysisId"
                    class="ai-analysis-selector__record"
                    :options="businessOptions"
                    :loading="businessLoading"
                    filterable
                    :filter="() => true"
                    clearable
                    reserve-keyword
                    :placeholder="
                      analysisType === 'customer' ? '搜索并选择客户' : '搜索并选择业务记录'
                    "
                    :empty="businessLoading ? '正在搜索…' : '输入名称搜索，选择一条业务记录'"
                    @focus="() => searchBusinessOptions('')"
                    @search="searchBusinessOptions"
                  />
                </div>
              </section>
              <div class="ai-query">
                <t-input
                  v-model="keywords"
                  clearable
                  placeholder="补充关键词，例如付款周期"
                  :maxlength="200"
                />
                <t-select
                  v-model="category"
                  :options="categories"
                  clearable
                  placeholder="全部文档类型"
                />
              </div>
            </details>
            <div class="ai-input-row">
              <t-textarea
                v-model="question"
                aria-label="业务分析问题"
                placeholder="输入问题，按 Enter 发送，Shift + Enter 换行…"
                :maxlength="2000"
                :autosize="{ minRows: 2, maxRows: 5 }"
                @keydown="handleQuestionKeydown"
              />
              <div class="ai-input-actions">
                <t-button v-if="running" theme="danger" variant="outline" @click="cancel"
                  >终止</t-button
                >
                <t-button
                  theme="primary"
                  :loading="submitting"
                  :disabled="running || question.trim().length < 2"
                  @click="ask"
                  >发送</t-button
                >
              </div>
            </div>
            <p class="ai-composer-hint">
              AI 仅使用当前账号有权访问的资料；分析结论附带证据，业务变更仍需人工确认。
            </p>
          </footer>
        </section>
      </main>
    </div>
    <t-drawer
      v-model:visible="sourceVisible"
      attach="body"
      :close-btn="true"
      :header="businessSource?.name || source?.document.name || '证据原文'"
      size="min(760px,100vw)"
      :footer="false"
      ><t-loading :loading="sourceLoading" style="width: 100%"
        ><t-alert v-if="sourceError" theme="error" :message="sourceError" />
        <section v-if="businessSource">
          <t-alert
            theme="info"
            message="以下内容来自当前账号有权查看的业务记录，具体信息以原始业务记录为准。"
          />
          <article
            v-for="(metric, index) in businessMetricsFor(businessSource)"
            :key="metric.label + '-' + index"
            class="ai-source"
          >
            <strong>{{ metric.label }}</strong>
            <p>{{ metric.value }}</p>
          </article>
          <p v-if="!businessMetricsFor(businessSource).length" class="doccrm-text-secondary">
            暂无可展示的业务明细。
          </p>
        </section>
        <article
          v-for="chunk in source?.items || []"
          :key="chunk.id"
          class="ai-source"
          :class="{ 'ai-source-active': chunk.ordinal === sourceOrdinal }"
        >
          <strong>{{ chunk.locator }}</strong>
          <p class="ai-answer">{{ chunk.text }}</p>
        </article></t-loading
      ></t-drawer
    >
    <FormDialog
      v-model:visible="draftVisible"
      title="新建跟进任务"
      :busy="draftSaving"
      width="640px"
      confirm-text="保存任务"
      @confirm="saveTask"
      ><div class="ai-task-dialog">
        <t-alert theme="info" message="请核对任务信息，保存后将自动加入任务管理。" /><t-alert
          v-if="suggestionLoading"
          theme="info"
          message="正在根据本次 AI 分析和已授权证据提炼任务内容…"
        /><t-alert
          v-if="suggestion && !suggestionLoading && aiSuccessVisible"
          theme="success"
          message="任务内容已根据 AI 分析建议填写，请核对后保存。"
        /><t-alert v-if="suggestionError" theme="warning" :message="suggestionError" /><t-alert
          v-if="draftError"
          theme="error"
          :message="draftError"
        /><t-form :data="task" label-align="top"
          ><t-form-item label="任务名称" required
            ><t-input v-model="task.name" :maxlength="191" /></t-form-item
          ><t-form-item v-if="customerOptions.length" label="关联客户"
            ><t-select
              v-model="task.customerId"
              :options="customerOptions"
              clearable /></t-form-item
          ><t-form-item label="截止时间" required
            ><t-date-picker v-model="task.dueAt" enable-time format="YYYY-MM-DD HH:mm:ss" />
            <p class="ai-task-hint">
              没有明确截止时间依据时默认设置为明天 18:00，请确认。
            </p></t-form-item
          ><t-form-item label="优先级"
            ><t-select
              v-model="task.priority"
              :options="[
                { value: 'LOW', label: '低' },
                { value: 'MEDIUM', label: '中' },
                { value: 'HIGH', label: '高' },
              ]"
            />
            <p v-if="suggestion?.priorityReason" class="ai-task-hint">
              AI 建议依据：{{ suggestion.priorityReason }}
            </p></t-form-item
          ><t-form-item label="任务说明"
            ><t-textarea
              v-model="task.description"
              :maxlength="2000"
              :autosize="{ minRows: 6 }"
              placeholder="填写跟进目标、执行事项和完成标准"
          /></t-form-item>
          <section v-if="suggestion" class="ai-task-source">
            <strong>AI 来源</strong>
            <p>本次 AI 分析：{{ run?.question }}</p>
            <p>
              引用 {{ suggestion.evidenceRefs.length }} 项已授权证据
              <template v-if="suggestion.model"> · 模型 {{ suggestion.model }}</template>
            </p>
            <p v-if="suggestion.customerName">关联客户：{{ suggestion.customerName }}</p>
          </section>
          <section v-if="similarTasks.length" class="ai-similar-tip">
            <p>该客户已有类似的待处理任务，是否查看已有任务？</p>
            <t-space>
              <t-button size="small" @click="openSimilarTask(similarTasks[0].id)"
                >查看已有任务</t-button
              >
              <t-button
                size="small"
                variant="outline"
                :disabled="similarAcknowledged"
                @click="similarAcknowledged = true"
                >{{ similarAcknowledged ? '已确认继续创建' : '继续创建' }}</t-button
              >
            </t-space>
          </section>
          <p v-if="!suggestion && !suggestionLoading" class="ai-task-hint">
            生成失败时可直接手工填写；保存后不会把手工内容标记为 AI 已验证建议。
          </p></t-form
        >
      </div></FormDialog
    >
    <AiPersonalSettingsDrawer
      :open="settingsDrawerVisible"
      @close="closeAiSettings"
      @saved="refreshAvailability"
    />
  </div>
</template>
<style scoped>
.ai-layout {
  display: grid;
  grid-template-columns: 230px minmax(0, 1fr);
  gap: 20px;
  align-items: start;
}
.ai-history {
  display: grid;
  gap: 12px;
  position: sticky;
  top: 12px;
  padding: 16px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 14px;
  background: var(--td-bg-color-container);
  box-shadow: 0 4px 18px rgba(22, 49, 86, 0.035);
}
.ai-history > strong {
  color: var(--td-text-color-primary);
  font-size: 14px;
}
.ai-main {
  display: grid;
  gap: 16px;
  min-width: 0;
}
.ai-history-item {
  background: var(--td-bg-color-container);
  border: 1px solid var(--td-border-level-1-color);
  border-radius: var(--td-radius-medium);
  text-align: left;
  padding: 12px;
  cursor: pointer;
  color: var(--td-text-color-primary);
}
.ai-history-item span {
  display: block;
  overflow-wrap: anywhere;
}
.ai-history-item small,
.ai-secondary {
  color: var(--td-text-color-secondary);
  font-size: var(--crm-font-caption);
  line-height: 1.8;
}
.ai-history-item.is-active {
  border-color: var(--td-brand-color);
  background: var(--crm-brand-soft);
}
.ai-model {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 16px;
  padding: 14px 16px;
  border: 1px solid var(--td-success-color-3);
  border-radius: 12px;
  background: var(--td-success-color-1);
  flex-wrap: wrap;
}
.ai-model--missing {
  border-color: var(--td-warning-color-3);
  background: var(--td-warning-color-1);
}
.ai-model__identity {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.ai-model__indicator {
  width: 10px;
  height: 10px;
  flex: 0 0 10px;
  border-radius: 50%;
  background: var(--td-warning-color);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--td-warning-color) 14%, transparent);
}
.ai-model__indicator.is-ready {
  background: var(--td-success-color);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--td-success-color) 14%, transparent);
}
.ai-model__copy {
  display: grid;
  gap: 3px;
  min-width: 0;
}
.ai-model__copy strong {
  color: var(--td-text-color-primary);
  font-size: 13px;
}
.ai-model__copy span {
  color: var(--td-text-color-secondary);
  font-size: 12px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.ai-model__actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.ai-composer :deep(.t-textarea__inner) {
  min-height: 112px;
  padding: 16px;
  border-radius: 10px;
  line-height: 1.7;
}
.ai-composer :deep(.t-card__body) {
  padding: 22px;
}
.ai-welcome {
  display: grid;
  gap: 22px;
  padding: 26px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 16px;
  background:
    radial-gradient(
      circle at 94% 0%,
      color-mix(in srgb, var(--td-brand-color) 10%, transparent),
      transparent 34%
    ),
    var(--td-bg-color-container);
  box-shadow: 0 4px 18px rgba(22, 49, 86, 0.035);
}
.ai-welcome__intro {
  max-width: 760px;
}
.ai-welcome__eyebrow {
  color: var(--td-brand-color);
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.14em;
}
.ai-welcome__intro h2 {
  margin: 8px 0 7px;
  color: var(--td-text-color-primary);
  font-size: clamp(19px, 2vw, 24px);
}
.ai-welcome__intro p {
  margin: 0;
  color: var(--td-text-color-secondary);
  font-size: 12px;
  line-height: 1.8;
}
.ai-welcome__features {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}
.ai-welcome__features article {
  display: flex;
  align-items: flex-start;
  gap: 11px;
  min-width: 0;
  padding: 14px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 11px;
  background: color-mix(in srgb, var(--crm-neutral-soft) 62%, var(--td-bg-color-container));
}
.ai-welcome__number {
  display: grid;
  width: 30px;
  height: 30px;
  flex: 0 0 30px;
  place-items: center;
  border-radius: 9px;
  background: var(--crm-brand-soft);
  color: var(--td-brand-color);
  font-size: 11px;
  font-weight: 800;
}
.ai-welcome__features strong {
  color: var(--td-text-color-primary);
  font-size: 12px;
}
.ai-welcome__features p {
  margin: 5px 0 0;
  color: var(--td-text-color-secondary);
  font-size: 11px;
  line-height: 1.65;
}
.ai-welcome__prompts {
  display: grid;
  gap: 11px;
  padding-top: 18px;
  border-top: 1px solid var(--td-border-level-1-color);
}
.ai-welcome__prompts > div:first-child {
  display: grid;
  gap: 3px;
}
.ai-welcome__prompts strong {
  color: var(--td-text-color-primary);
  font-size: 13px;
}
.ai-welcome__prompts span {
  color: var(--td-text-color-secondary);
  font-size: 11px;
}
.ai-welcome__prompt-list {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 9px;
}
.ai-welcome__prompt-list button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  padding: 12px 13px;
  border: 1px solid var(--td-border-level-2-color);
  border-radius: 10px;
  background: var(--td-bg-color-container);
  color: var(--td-text-color-primary);
  font-size: 11px;
  text-align: left;
  cursor: pointer;
  transition:
    border-color 0.18s ease,
    background 0.18s ease;
}
.ai-welcome__prompt-list button:hover {
  border-color: var(--td-brand-color);
  background: var(--crm-brand-soft);
}
.ai-welcome__prompt-list button span {
  color: var(--td-brand-color);
  font-size: 16px;
}
@media (max-width: 640px) {
  .ai-model {
    align-items: flex-start;
    flex-direction: column;
  }
  .ai-model__actions {
    width: 100%;
  }
}
.ai-query {
  display: grid;
  grid-template-columns: minmax(160px, 1fr) 180px auto auto;
  gap: 10px;
  margin-top: 12px;
}
.ai-query > * {
  min-width: 0;
}
.ai-answer {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.9;
}
.ai-section h3 {
  font-size: 15px;
  margin-top: 22px;
}
.ai-question {
  font-weight: 600;
  overflow-wrap: anywhere;
}
.ai-steps {
  display: grid;
  gap: 12px;
}
.ai-steps > div {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.ai-steps small {
  color: var(--td-text-color-secondary);
}
.ai-evidence {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.ai-evidence article,
.ai-draft,
.ai-source {
  border: 1px solid var(--td-border-level-1-color);
  border-radius: var(--td-radius-medium);
  padding: 14px;
  overflow-wrap: anywhere;
}
.ai-evidence strong {
  margin-left: 8px;
}
.ai-draft + .ai-draft,
.ai-source + .ai-source {
  margin-top: 12px;
}
.ai-source-active {
  border-color: var(--td-brand-color);
  background: var(--crm-brand-soft);
}
@media (max-width: 1100px) {
  .ai-query {
    grid-template-columns: 1fr 1fr;
  }
  .ai-layout {
    grid-template-columns: 190px minmax(0, 1fr);
  }
}
@media (max-width: 760px) {
  .ai-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .ai-welcome {
    padding: 18px;
  }
  .ai-welcome__features,
  .ai-welcome__prompt-list {
    grid-template-columns: minmax(0, 1fr);
  }
  .ai-history {
    position: static;
  }
  .ai-history-item {
    display: block;
  }
  .ai-history {
    max-height: 300px;
    overflow-y: auto;
  }
  .ai-evidence {
    grid-template-columns: 1fr;
  }
  .ai-query {
    grid-template-columns: minmax(0, 1fr);
  }
  .ai-composer :deep(.t-card__body) {
    padding: 16px;
  }
}
.ai-result {
  border-top: 3px solid var(--td-ai-color);
}
.ai-process summary {
  cursor: pointer;
  color: var(--td-text-color-secondary);
  margin: 12px 0;
}
.ai-steps {
  padding: 12px;
  background: var(--crm-neutral-soft);
  border-radius: var(--crm-radius-control);
}

.ai-history {
  border-radius: var(--crm-radius);
  box-shadow: var(--crm-shadow);
}
.ai-history-item:hover {
  border-color: #b4d2fb;
  background: var(--crm-neutral-soft);
}
.ai-query {
  grid-template-columns: minmax(120px, 1fr) minmax(120px, 180px) auto;
}
.ai-query > .t-button:last-child:nth-child(4) {
  grid-column: 3;
}
.ai-question {
  padding: 16px;
  background: var(--crm-brand-soft);
  border-radius: 12px 12px 3px 12px;
  color: #22466f;
}
.ai-section {
  padding: 0 16px 8px;
  border-left: 2px solid #ffd6a1;
}
.ai-section h3 {
  color: #8a550a;
}
.ai-result :deep(.t-card__header) {
  background: linear-gradient(90deg, var(--crm-ai-soft), #fff);
  border-radius: var(--crm-radius) var(--crm-radius) 0 0;
}
.ai-evidence article {
  background: var(--crm-neutral-soft);
}
@media (max-width: 1100px) {
  .ai-query {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .ai-query > .t-button:last-child:nth-child(4) {
    grid-column: auto;
  }
}
@media (max-width: 760px) {
  .ai-query {
    grid-template-columns: minmax(0, 1fr);
  }
}

/* Give the AI workspace the full application canvas instead of the generic CRM page width. */
.doccrm-page.ai-workspace {
  width: 100%;
  max-width: none;
  min-width: 0;
  margin: 0;
}
.ai-layout {
  display: grid;
  grid-template-columns: minmax(220px, 248px) minmax(0, 1fr);
  gap: 18px;
  align-items: stretch;
  min-height: calc(100vh - 224px);
}
.ai-history {
  position: sticky;
  top: 12px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  height: calc(100vh - 224px);
  min-height: 520px;
  max-height: calc(100vh - 224px);
  overflow-y: auto;
  padding: 16px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 14px;
  background: var(--td-bg-color-container);
  box-shadow: 0 4px 18px rgba(22, 49, 86, 0.035);
}
.ai-history__head {
  display: grid;
  gap: 12px;
}
.ai-history__head > strong {
  color: var(--td-text-color-primary);
  font-size: 14px;
}
.ai-history__group {
  display: grid;
  gap: 8px;
}
.ai-history__group-title {
  padding: 0 3px;
  color: var(--td-text-color-placeholder);
  font-size: 12px;
}
.ai-history-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 11px 10px;
  border: 1px solid transparent;
  border-radius: 9px;
  background: transparent;
  color: var(--td-text-color-primary);
  text-align: left;
  cursor: pointer;
  transition:
    background 0.18s ease,
    border-color 0.18s ease;
}
.ai-history-item span {
  overflow: hidden;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ai-history-item small {
  color: var(--td-text-color-placeholder);
  font-size: 10px;
}
.ai-history-item:hover {
  border-color: var(--td-brand-color-2);
  background: var(--crm-neutral-soft);
}
.ai-history-item.is-active {
  border-color: var(--td-brand-color-3);
  background: var(--crm-brand-soft);
  color: var(--td-brand-color);
}
.ai-history__empty {
  padding: 18px 8px;
  color: var(--td-text-color-placeholder);
  font-size: 12px;
  line-height: 1.7;
  text-align: center;
}
.ai-main {
  min-width: 0;
  min-height: 0;
  height: calc(100vh - 224px);
}
.ai-chat-shell {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 520px;
  overflow: hidden;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 14px;
  background: var(--td-bg-color-container);
  box-shadow: 0 4px 18px rgba(22, 49, 86, 0.035);
}
.ai-chat-header {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 20px;
  border-bottom: 1px solid var(--td-border-level-1-color);
  background: rgba(255, 255, 255, 0.96);
}
.ai-chat-header__model,
.ai-chat-header__actions {
  display: flex;
  align-items: center;
  gap: 10px;
}
.ai-chat-header__model > div {
  display: grid;
  gap: 3px;
}
.ai-chat-header__model strong {
  color: var(--td-text-color-primary);
  font-size: 12px;
}
.ai-chat-header__model small {
  color: var(--td-text-color-secondary);
  font-size: 11px;
}
.ai-messages {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 24px clamp(16px, 2vw, 36px);
  background: #fff;
  scroll-behavior: smooth;
}
.ai-message-list {
  display: grid;
  gap: 28px;
  width: min(100%, 1360px);
  margin: 0 auto;
}
.ai-turn {
  display: grid;
  gap: 18px;
}
.ai-user-message {
  display: flex;
  align-items: flex-start;
  justify-content: flex-end;
  gap: 10px;
}
.ai-user-message__avatar,
.ai-assistant-avatar {
  display: grid;
  flex: 0 0 32px;
  width: 32px;
  height: 32px;
  place-items: center;
  border-radius: 50%;
  font-size: 11px;
  font-weight: 700;
}
.ai-user-message__avatar {
  order: 2;
  background: var(--crm-neutral-soft);
  color: var(--td-text-color-secondary);
}
.ai-user-message__bubble {
  max-width: min(78%, 720px);
  padding: 12px 16px;
  border-radius: 15px 15px 4px 15px;
  background: var(--crm-brand-soft);
  color: #24476f;
  font-size: 13px;
  line-height: 1.8;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.ai-assistant-message {
  display: flex;
  align-items: flex-start;
  gap: 11px;
  min-width: 0;
}
.ai-assistant-avatar {
  flex-basis: 34px;
  width: 34px;
  height: 34px;
  background: #eaf2ff;
  color: var(--td-brand-color);
  box-shadow: inset 0 0 0 1px #d9e8ff;
}
.ai-assistant-content {
  display: grid;
  flex: 1 1 auto;
  gap: 12px;
  min-width: 0;
}
.ai-assistant-heading,
.ai-answer-card__title,
.ai-evidence-panel__heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.ai-assistant-heading strong,
.ai-answer-card__title strong,
.ai-evidence-panel__heading strong {
  color: var(--td-text-color-primary);
  font-size: 13px;
}
.ai-run-meta {
  margin: -7px 0 0;
  color: var(--td-text-color-placeholder);
  font-size: 11px;
}
.ai-process {
  padding: 12px 14px;
  border: 1px solid #e5edf8;
  border-radius: 10px;
  background: #f8faff;
}
.ai-process summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 0;
  color: var(--td-text-color-primary);
  cursor: pointer;
  list-style-position: inside;
}
.ai-process__summary-title {
  font-size: 12px;
  font-weight: 650;
}
.ai-process__summary-meta {
  color: var(--td-text-color-placeholder);
  font-size: 10px;
}
.ai-steps {
  display: grid;
  gap: 11px;
  margin-top: 13px;
  padding: 2px 0 2px 3px;
  background: transparent;
}
.ai-step {
  display: grid;
  grid-template-columns: 26px auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 9px;
  min-width: 0;
}
.ai-step__index {
  color: #91a4bd;
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}
.ai-step__label {
  min-width: 0;
  color: var(--td-text-color-primary);
  font-size: 12px;
  overflow-wrap: anywhere;
}
.ai-step small {
  color: var(--td-text-color-placeholder);
  font-size: 10px;
  white-space: nowrap;
}
.ai-steps__waiting {
  padding: 4px 0;
  color: var(--td-text-color-secondary);
  font-size: 12px;
}
.ai-answer-card {
  display: grid;
  gap: 14px;
  padding: 17px 19px;
  border: 1px solid var(--td-border-level-1-color);
  border-left: 3px solid var(--td-ai-color);
  border-radius: 10px;
  background: #fff;
}
.ai-answer-card__title {
  padding-bottom: 10px;
  border-bottom: 1px solid var(--td-border-level-1-color);
}
.ai-section {
  margin: 0;
  padding: 0 0 0 13px;
  border-left: 2px solid #ffd6a1;
}
.ai-section h3 {
  margin: 0 0 8px;
  color: #8a550a;
  font-size: 13px;
}
.ai-section .ai-answer {
  margin: 0;
  color: var(--td-text-color-primary);
  font-size: 12px;
}
.ai-answer {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.9;
}
.ai-generating {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 9px;
  background: #f8faff;
  color: var(--td-text-color-secondary);
  font-size: 12px;
}
.ai-generating__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--td-brand-color);
  box-shadow: 0 0 0 4px var(--crm-brand-soft);
  animation: ai-pulse 1.2s ease-in-out infinite;
}
@keyframes ai-pulse {
  50% {
    opacity: 0.35;
    transform: scale(0.82);
  }
}
.ai-evidence-panel,
.ai-drafts-panel {
  display: grid;
  gap: 12px;
  padding: 14px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 10px;
  background: #fbfcfe;
}
.ai-evidence-panel__heading span {
  color: var(--td-text-color-placeholder);
  font-size: 10px;
}
.ai-evidence {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.ai-evidence-item {
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 8px;
  background: #fff;
}
.ai-evidence-item__title {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.ai-evidence-item__title strong {
  min-width: 0;
  margin-left: 0;
  color: var(--td-text-color-primary);
  font-size: 12px;
  overflow-wrap: anywhere;
}
.ai-evidence-item__action {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--td-border-level-1-color);
}
.ai-drafts-panel > strong {
  font-size: 12px;
}
.ai-drafts-panel > summary {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  font-size: 12px;
}
.ai-drafts-panel > summary span {
  color: var(--td-text-color-placeholder);
  font-size: 11px;
}
.ai-chat-composer {
  display: grid;
  flex: 0 0 auto;
  gap: 10px;
  padding: 12px 20px 14px;
  border-top: 1px solid var(--td-border-level-1-color);
  background: #fff;
}
.ai-filter-panel summary {
  color: var(--td-text-color-secondary);
  cursor: pointer;
  font-size: 11px;
}
.ai-filter-panel summary span {
  margin-left: 6px;
  color: var(--td-text-color-placeholder);
}
.ai-business-filter {
  display: grid;
  grid-template-columns: 150px minmax(160px, 1fr) auto;
  gap: 8px;
  margin-top: 10px;
}
.ai-business-filter__result {
  grid-column: 1 / -1;
}
.ai-filter-hint {
  margin: 7px 0 0;
  color: var(--td-text-color-placeholder);
  font-size: 10px;
  line-height: 1.6;
}
.ai-filter-panel .ai-query {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 190px;
  gap: 10px;
  margin-top: 10px;
}
.ai-input-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: end;
  gap: 12px;
}
.ai-input-row :deep(.t-textarea__inner) {
  min-height: 66px;
  padding: 12px 14px;
  border-radius: 10px;
  line-height: 1.7;
}
.ai-input-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ai-composer-hint {
  margin: 0;
  color: var(--td-text-color-placeholder);
  font-size: 10px;
  line-height: 1.6;
}
.ai-welcome {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
  width: min(100%, 760px);
  min-height: 100%;
  margin: 0 auto;
  padding: 24px 16px;
  border: 0;
  background: transparent;
  box-shadow: none;
  text-align: center;
}
.ai-welcome__avatar {
  display: grid;
  width: 52px;
  height: 52px;
  place-items: center;
  border-radius: 17px;
  background: #eaf2ff;
  color: var(--td-brand-color);
  font-size: 16px;
  font-weight: 800;
}
.ai-welcome h2 {
  margin: 0;
  color: var(--td-text-color-primary);
  font-size: clamp(20px, 2vw, 26px);
}
.ai-welcome > p {
  max-width: 580px;
  margin: 0;
  color: var(--td-text-color-secondary);
  font-size: 12px;
  line-height: 1.8;
}
.ai-welcome__prompts {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 9px;
  width: 100%;
  margin-top: 12px;
  padding: 0;
  border: 0;
}
.ai-welcome__prompts button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 9px;
  background: #fff;
  color: var(--td-text-color-primary);
  font-size: 11px;
  text-align: left;
  cursor: pointer;
}
.ai-welcome__prompts button:hover {
  border-color: var(--td-brand-color);
  background: var(--crm-brand-soft);
}
.ai-welcome__prompts button span {
  color: var(--td-brand-color);
}
.ai-history .t-pagination {
  margin-top: auto;
}
@media (max-width: 900px) {
  .ai-layout {
    grid-template-columns: 210px minmax(0, 1fr);
    gap: 12px;
  }
  .ai-evidence {
    grid-template-columns: 1fr;
  }
  .ai-step {
    grid-template-columns: 22px auto minmax(0, 1fr);
  }
  .ai-step small {
    grid-column: 3;
  }
}
@media (max-width: 700px) {
  .ai-layout {
    grid-template-columns: minmax(0, 1fr);
    min-height: 0;
  }
  .ai-history {
    position: static;
    height: auto;
    min-height: 0;
    max-height: 220px;
  }
  .ai-main {
    height: calc(100vh - 450px);
    min-height: 520px;
  }
  .ai-chat-header {
    padding: 12px;
  }
  .ai-messages {
    padding: 18px 12px;
  }
  .ai-chat-composer {
    padding: 10px 12px;
  }
  .ai-business-filter,
  .ai-analysis-selector__controls,
  .ai-filter-panel .ai-query,
  .ai-welcome__prompts {
    grid-template-columns: 1fr;
  }
  .ai-user-message__bubble {
    max-width: 88%;
  }
  .ai-input-row {
    grid-template-columns: minmax(0, 1fr);
  }
  .ai-input-actions {
    justify-content: flex-end;
  }
}

/* Compact, chat-first business context selector and readable answer sections. */
.ai-analysis-selector {
  display: grid;
  gap: 7px;
  padding: 10px 12px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 10px;
  background: var(--crm-neutral-soft);
}
.ai-analysis-selector__heading {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
}
.ai-analysis-selector__heading strong {
  color: var(--td-text-color-primary);
  font-size: 12px;
}
.ai-analysis-selector__heading span {
  color: var(--td-text-color-placeholder);
  font-size: 10px;
}
.ai-analysis-selector__controls {
  display: grid;
  grid-template-columns: 148px minmax(0, 1fr);
  gap: 9px;
  min-width: 0;
}
.ai-analysis-selector__controls > * {
  min-width: 0;
}
.ai-filter-panel {
  padding: 0 2px;
}
.ai-filter-panel summary {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 2px 0;
  color: var(--td-text-color-secondary);
  font-size: 11px;
}
.ai-filter-panel summary strong {
  color: var(--td-text-color-secondary);
  font-weight: 600;
}
.ai-filter-panel summary span {
  margin: 0;
  color: var(--td-text-color-placeholder);
}
.ai-filter-panel[open] {
  padding-bottom: 3px;
}
.ai-filter-panel .ai-analysis-selector {
  margin-top: 8px;
}
.ai-filter-panel .ai-query {
  margin-top: 8px;
}
.ai-filter-panel__badge {
  padding: 1px 9px;
  border-radius: 999px;
  background: var(--td-brand-color-light, #eef3ff);
  color: var(--td-brand-color);
  font-size: 10px;
  font-style: normal;
  font-weight: 600;
}
.ai-answer-card {
  gap: 11px;
  padding: 15px 17px;
}
.ai-section {
  padding: 0 0 0 12px;
  border-left-color: var(--crm-brand-soft);
}
.ai-section h3 {
  color: var(--td-text-color-primary);
  font-size: 13px;
}
.ai-section .ai-answer {
  font-size: 13px;
  line-height: 1.85;
}
.ai-answer-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 3px;
  margin-top: -2px;
  padding-top: 8px;
  border-top: 1px solid var(--td-border-level-1-color);
}
.ai-answer-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--td-text-color-placeholder);
  cursor: pointer;
  transition:
    background 0.15s ease,
    color 0.15s ease;
}
.ai-answer-action:hover:not(:disabled) {
  background: var(--crm-brand-soft);
  color: var(--td-brand-color);
}
.ai-answer-action:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
.ai-answer-action svg {
  width: 16px;
  height: 16px;
}
.ai-answer-action.is-loading svg {
  animation: ai-answer-action-spin 1s linear infinite;
}
@keyframes ai-answer-action-spin {
  to {
    transform: rotate(360deg);
  }
}
.ai-task-dialog {
  display: grid;
  gap: 12px;
}
.ai-task-hint {
  margin: 6px 0 0;
  color: var(--td-text-color-secondary);
  font-size: var(--crm-font-caption);
  line-height: 1.7;
}
.ai-task-source,
.ai-similar-tip {
  margin-top: 12px;
  padding: 12px 14px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 10px;
  background: var(--td-bg-color-container-hover);
  overflow-wrap: anywhere;
}
.ai-task-source strong,
.ai-similar-tip strong {
  color: var(--td-text-color-primary);
}
.ai-task-source p,
.ai-similar-tip p {
  margin: 4px 0 0;
  color: var(--td-text-color-secondary);
  font-size: var(--crm-font-caption);
  line-height: 1.7;
}
.ai-similar-tip {
  border-color: var(--td-warning-color-3);
  background: var(--td-warning-color-1);
}
.ai-similar-tip p {
  color: var(--td-text-color-primary);
}
</style>
