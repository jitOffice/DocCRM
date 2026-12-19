<script setup lang="ts">
import { toUserMessage } from '@/utils/user-message';
import { onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  closeoutApi,
  businessLabels,
  businessLink,
  lifecyclePhases,
  type Lifecycle,
  type LifecycleEvent,
} from '@/services/closeout';
import { formatCurrency } from '@/utils/money';
import { displayEnum, formatDisplayDateTime } from '@/utils/display';
import { formatAction } from '@/utils/format';
import { HelpCircleIcon, RefreshIcon } from 'tdesign-icons-vue-next';

const props = defineProps<{ customerId: string }>();
const router = useRouter();
const data = ref<Lifecycle | null>(null);
const error = ref('');
const busy = ref(false);
const refreshing = ref(false);
const pages = ref<Record<string, number>>({});
const expanded = ref<Record<string, Array<string | number>>>({});
const eventPage = ref(1);
const eventSearch = ref('');
const eventSort = ref<'latest' | 'earliest'>('latest');
let generation = 0;

const eventSortOptions = [
  { label: '最新事件优先', value: 'latest' },
  { label: '最早事件优先', value: 'earliest' },
];
const emptyMessages: Record<string, string> = {
  lead: '暂无关联线索',
  customer: '暂无客户信息',
  contact: '暂无关联联系人',
  activity: '暂无跟进记录',
  opportunity: '暂无销售商机',
  quote: '暂无报价记录',
  contract: '暂无签约合同',
  payment: '暂无应收计划',
  receipt: '暂无回款记录',
  delivery: '暂无交付项目',
  ticket: '暂无服务工单',
  success: '暂无客户成功 / 续约增购记录',
};
const summaryActions: Record<string, string> = {
  created: '创建',
  updated: '更新',
  deleted: '删除',
  shared: '共享',
  share_revoked: '撤销共享',
  stage_changed: '阶段变更',
  status_changed: '状态变更',
  approval_changed: '审批状态变更',
  recorded: '登记',
  reversed: '冲销',
  cancelled: '取消',
  archived: '归档',
  converted: '转化',
  pool_released: '移入公海',
  pool_claimed: '领取',
};

function sectionOf(kind: string) {
  return data.value?.sections[kind];
}
function panelCount(kind: string) {
  const section = sectionOf(kind);
  if (!section?.authorized) return '（无权查看）';
  return '（' + section.total + '）';
}
function isQuiet(kind: string) {
  const section = sectionOf(kind);
  return !section?.authorized || section.total === 0;
}
function emptyText(kind: string) {
  return emptyMessages[kind] || '暂无业务记录';
}
function recordTime(row: {
  receivedAt?: string;
  signDate?: string;
  occurredAt?: string;
  startDate?: string;
  updatedAt?: string;
  createdAt: string;
}) {
  return formatDisplayDateTime(
    row.receivedAt ||
      row.signDate ||
      row.occurredAt ||
      row.startDate ||
      row.updatedAt ||
      row.createdAt,
  );
}
function eventSummary(event: LifecycleEvent) {
  return (event.summary || '')
    .replace(/[a-z][a-z0-9]*(?:_[a-z0-9]+)*/g, (token) => summaryActions[token] ?? '')
    .replace(/\b[A-Z][A-Z0-9_]{2,}\b/g, '')
    .replace(/[_.]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
function eventTitle(event: LifecycleEvent) {
  const summary = eventSummary(event);
  if (summary && !['业务记录创建', '业务记录更新', '业务记录删除'].includes(summary))
    return summary;
  return formatAction(event.action);
}
function eventLink(event: LifecycleEvent) {
  return businessLink(event.target.businessType, {
    id: event.target.recordId,
    planId: event.target.planId,
  });
}
function setExpanded(phaseKey: string, value: Array<string | number>) {
  expanded.value[phaseKey] = value;
}

async function pageEvents(page = 1) {
  const customer = props.customerId;
  const request = ++generation;
  busy.value = true;
  error.value = '';
  try {
    const result = await closeoutApi.lifecycle(customer, page, eventSearch.value, eventSort.value);
    if (request !== generation || customer !== props.customerId || !data.value) return;
    data.value.events = result.events;
    data.value.eventTotal = result.eventTotal;
    data.value.eventPageSize = result.eventPageSize;
    data.value.eventSort = result.eventSort;
    eventPage.value = page;
  } catch (cause) {
    if (request === generation) error.value = toUserMessage(cause, '历史事件加载失败');
  } finally {
    if (request === generation) busy.value = false;
  }
}

async function pageRecords(kind: string, page: number) {
  const customer = props.customerId;
  const request = ++generation;
  busy.value = true;
  error.value = '';
  try {
    const result = await closeoutApi.customerRecords(customer, kind, page);
    if (request !== generation || customer !== props.customerId || !data.value) return;
    data.value.sections[kind] = { authorized: true, ...result };
    pages.value[kind] = page;
  } catch (cause) {
    if (request === generation) error.value = toUserMessage(cause, '分页加载失败');
  } finally {
    if (request === generation) busy.value = false;
  }
}

async function load(reset = false) {
  const customer = props.customerId;
  const request = ++generation;
  if (reset) {
    data.value = null;
    expanded.value = {};
    eventPage.value = 1;
    eventSearch.value = '';
    eventSort.value = 'latest';
  }
  // A refresh reloads the first page of every section, so reset its pager state.
  pages.value = {};
  refreshing.value = true;
  error.value = '';
  try {
    const result = await closeoutApi.lifecycle(
      customer,
      eventPage.value,
      eventSearch.value,
      eventSort.value,
    );
    if (request !== generation || customer !== props.customerId) return;
    data.value = result;
    eventPage.value = result.eventPage || eventPage.value;
    eventSort.value = result.eventSort || eventSort.value;
  } catch (cause) {
    if (request === generation) error.value = toUserMessage(cause, '加载失败');
  } finally {
    if (request === generation) {
      refreshing.value = false;
      busy.value = false;
    }
  }
}

function refresh() {
  void load(false);
}

watch(
  () => props.customerId,
  () => {
    expanded.value = {};
    void load(true);
  },
);
onMounted(() => {
  void load(true);
});
</script>

<template>
  <section class="lifecycle-panel">
    <header class="lifecycle-head">
      <div class="lifecycle-head__title">
        <h3>全生命周期</h3>
        <p>
          以下展示当前客户关联的业务记录及历史事件。
          <t-tooltip content="仅展示当前账号有权查看的业务记录。" placement="top">
            <HelpCircleIcon class="lifecycle-head__help" aria-label="数据权限说明" />
          </t-tooltip>
        </p>
      </div>
      <t-button variant="outline" size="small" :loading="refreshing" @click="refresh">
        <template #icon><RefreshIcon /></template>刷新
      </t-button>
    </header>

    <t-alert v-if="error" theme="error" :message="error" />

    <div v-if="!data" class="lifecycle-loading">
      <t-loading :loading="refreshing" size="small" />
      <span>{{ refreshing ? '正在加载生命周期...' : '生命周期数据暂不可用' }}</span>
    </div>

    <template v-else>
      <section
        v-for="phase in lifecyclePhases"
        :key="phase.key"
        class="lifecycle-phase"
        :aria-labelledby="'lifecycle-phase-' + phase.key"
      >
        <h4 :id="'lifecycle-phase-' + phase.key" class="lifecycle-phase__title">
          {{ phase.title }}
        </h4>
        <t-collapse
          borderless
          :value="expanded[phase.key] || []"
          @change="(value: Array<string | number>) => setExpanded(phase.key, value)"
        >
          <t-collapse-panel v-for="kind in phase.kinds" :key="kind" :value="kind">
            <template #header>
              <span class="lifecycle-panel-title" :class="{ 'is-quiet': isQuiet(kind) }">
                <span>{{ businessLabels[kind] || '业务记录' }}</span>
                <span class="lifecycle-panel-count">{{ panelCount(kind) }}</span>
              </span>
            </template>

            <template v-if="sectionOf(kind)">
              <template v-if="sectionOf(kind)?.authorized">
                <article
                  v-for="row in sectionOf(kind)?.items || []"
                  :key="row.id"
                  class="lifecycle-record"
                >
                  <div class="lifecycle-record__head">
                    <t-link @click="router.push(businessLink(String(kind), row))">
                      {{ row.name }}
                    </t-link>
                    <t-tag v-if="row.status || row.stage" variant="light" size="small">
                      {{ displayEnum(row.status || row.stage) }}
                    </t-tag>
                  </div>
                  <p class="lifecycle-record__meta">
                    <span v-if="row.kind">业务类型：{{ displayEnum(row.kind) }}</span>
                    <span v-if="row.health">客户健康：{{ displayEnum(row.health) }}</span>
                    <span v-if="row.version">第 {{ row.version }} 版</span>
                    <span v-if="row.amount">
                      {{ formatCurrency(row.amount, row.currency) }}
                    </span>
                    <span>业务时间：{{ recordTime(row) }}</span>
                  </p>
                  <p v-if="row.contractId" class="lifecycle-record__link">
                    原合同
                    <t-link @click="router.push(businessLink('contract', { id: row.contractId }))">
                      查看原合同
                    </t-link>
                  </p>
                  <p v-if="row.outcomeContractId" class="lifecycle-record__link">
                    达成合同
                    <t-link
                      @click="router.push(businessLink('contract', { id: row.outcomeContractId }))"
                    >
                      查看达成合同
                    </t-link>
                  </p>
                  <p v-if="row.deliveryId" class="lifecycle-record__link">
                    交付项目
                    <t-link @click="router.push(businessLink('delivery', { id: row.deliveryId }))">
                      查看交付项目
                    </t-link>
                  </p>
                  <p v-if="row.ticketId" class="lifecycle-record__link">
                    服务工单
                    <t-link @click="router.push(businessLink('ticket', { id: row.ticketId }))">
                      查看服务工单
                    </t-link>
                  </p>
                </article>
                <p v-if="!(sectionOf(kind)?.items || []).length" class="lifecycle-empty">
                  {{ emptyText(kind) }}
                </p>
                <t-pagination
                  v-if="(sectionOf(kind)?.total || 0) > 100"
                  :current="pages[kind] || 1"
                  :total="sectionOf(kind)?.total || 0"
                  :page-size="100"
                  :show-page-size="false"
                  @current-change="pageRecords(kind, $event)"
                />
              </template>
              <p v-else class="lifecycle-empty">当前账号无权查看该业务记录。</p>
            </template>
          </t-collapse-panel>
        </t-collapse>
      </section>

      <section class="lifecycle-events">
        <div class="lifecycle-events__head">
          <h4>生命周期事件</h4>
          <span>{{ data.eventTotal || 0 }} 条</span>
        </div>
        <div class="lifecycle-events__tools">
          <t-input
            v-model="eventSearch"
            clearable
            placeholder="搜索事件或操作人姓名"
            @enter="pageEvents(1)"
            @clear="pageEvents(1)"
          />
          <t-select
            v-model="eventSort"
            :options="eventSortOptions"
            aria-label="事件时间排序"
            @change="pageEvents(1)"
          />
          <t-button variant="outline" :loading="busy" @click="pageEvents(1)">搜索</t-button>
        </div>

        <div v-if="data.events.length" class="lifecycle-timeline">
          <article v-for="event in data.events" :key="event.id" class="lifecycle-event">
            <time>{{ formatDisplayDateTime(event.createdAt) }}</time>
            <t-link class="lifecycle-event__title" @click="router.push(eventLink(event))">
              {{ eventTitle(event) }}
            </t-link>
            <dl>
              <div v-if="event.targetName">
                <dt>业务名称</dt>
                <dd>{{ event.targetName }}</dd>
              </div>
              <div v-if="eventSummary(event) && eventSummary(event) !== eventTitle(event)">
                <dt>事件摘要</dt>
                <dd>{{ eventSummary(event) }}</dd>
              </div>
              <div>
                <dt>操作人</dt>
                <dd>{{ event.actorName || '系统' }}</dd>
              </div>
              <div>
                <dt>操作结果</dt>
                <dd>{{ event.result === 'FAILURE' ? '失败' : '成功' }}</dd>
              </div>
            </dl>
          </article>
        </div>
        <p v-else class="lifecycle-empty">
          {{ eventSearch ? '未找到匹配的事件' : '暂无生命周期事件' }}
        </p>

        <t-pagination
          v-if="(data.eventTotal || 0) > (data.eventPageSize || 20)"
          :current="eventPage"
          :total="data.eventTotal || 0"
          :page-size="data.eventPageSize || 20"
          :show-page-size="false"
          @current-change="pageEvents"
        />
      </section>
    </template>
  </section>
</template>

<style scoped>
.lifecycle-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  max-width: 100%;
  overflow-wrap: anywhere;
}

.lifecycle-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  min-width: 0;
  padding-bottom: 4px;
}

.lifecycle-head__title {
  min-width: 0;
}

.lifecycle-head h3 {
  margin: 0 0 4px;
  color: var(--td-text-color-primary);
  font-size: 16px;
  font-weight: 650;
  line-height: 1.5;
}

.lifecycle-head p {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  margin: 0;
  color: var(--td-text-color-secondary);
  font-size: 12px;
  line-height: 1.7;
}

.lifecycle-head__help {
  color: var(--td-text-color-placeholder);
  cursor: help;
  vertical-align: middle;
}

.lifecycle-head :deep(.t-button) {
  flex: 0 0 auto;
}

.lifecycle-loading {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 96px;
  color: var(--td-text-color-secondary);
  font-size: 13px;
}

.lifecycle-phase {
  min-width: 0;
  margin: 0;
}

.lifecycle-phase + .lifecycle-phase {
  margin-top: 14px;
}

.lifecycle-phase__title {
  margin: 0 0 4px;
  padding-left: 2px;
  color: var(--td-brand-color);
  font-size: 14px;
  font-weight: 650;
  line-height: 1.5;
  letter-spacing: 0.01em;
}

.lifecycle-panel-title {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  min-width: 0;
  color: var(--td-text-color-primary);
  font-size: 14px;
  font-weight: 500;
  line-height: 1.5;
}

.lifecycle-panel-title.is-quiet {
  color: var(--td-text-color-placeholder);
}

.lifecycle-panel-count {
  font-size: 12px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
}

.lifecycle-phase :deep(.t-collapse-panel__header) {
  min-width: 0;
  padding: 9px 10px;
  border-radius: var(--crm-radius-control);
}

.lifecycle-phase :deep(.t-collapse-panel__header:hover) {
  background: var(--td-bg-color-container-hover);
}

.lifecycle-phase :deep(.t-collapse-panel__content) {
  min-width: 0;
  padding: 0 10px 10px;
}

.lifecycle-record {
  min-width: 0;
  padding: 10px 0;
  border-bottom: 1px solid var(--td-border-level-1-color);
}

.lifecycle-record:last-of-type {
  border-bottom: 0;
  padding-bottom: 2px;
}

.lifecycle-record__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 10px;
  min-width: 0;
}

.lifecycle-record__head :deep(.t-link) {
  min-width: 0;
  font-weight: 500;
  overflow-wrap: anywhere;
}

.lifecycle-record__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 12px;
  margin: 5px 0 0;
  color: var(--td-text-color-secondary);
  font-size: 12px;
  line-height: 1.7;
}

.lifecycle-record__link {
  margin: 5px 0 0;
  color: var(--td-text-color-secondary);
  font-size: 12px;
  line-height: 1.7;
}

.lifecycle-empty {
  margin: 0;
  padding: 12px 2px;
  color: var(--td-text-color-placeholder);
  font-size: 13px;
  line-height: 1.7;
}

.lifecycle-phase :deep(.t-pagination) {
  margin-top: 8px;
}

.lifecycle-events {
  min-width: 0;
  margin-top: 6px;
  padding-top: 16px;
  border-top: 1px solid var(--td-border-level-1-color);
}

.lifecycle-events__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}

.lifecycle-events__head h4 {
  margin: 0;
  color: var(--td-text-color-primary);
  font-size: 15px;
  font-weight: 650;
  line-height: 1.5;
}

.lifecycle-events__head span {
  color: var(--td-text-color-placeholder);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.lifecycle-events__tools {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 150px auto;
  gap: 8px;
  align-items: center;
  margin-bottom: 14px;
}

.lifecycle-timeline {
  position: relative;
  padding-left: 20px;
}

.lifecycle-timeline::before {
  content: '';
  position: absolute;
  top: 6px;
  bottom: 6px;
  left: 5px;
  width: 2px;
  border-radius: 2px;
  background: var(--td-border-level-1-color);
}

.lifecycle-event {
  position: relative;
  min-width: 0;
  padding: 0 0 18px;
}

.lifecycle-event:last-child {
  padding-bottom: 4px;
}

.lifecycle-event::before {
  content: '';
  position: absolute;
  top: 5px;
  left: -19px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--td-brand-color);
  box-shadow: 0 0 0 3px var(--td-brand-color-light);
}

.lifecycle-event time {
  display: block;
  margin-bottom: 2px;
  color: var(--td-text-color-placeholder);
  font-size: 12px;
  line-height: 1.6;
  font-variant-numeric: tabular-nums;
}

.lifecycle-event__title {
  display: inline-block;
  max-width: 100%;
  color: var(--td-text-color-primary);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.lifecycle-event dl {
  display: grid;
  gap: 2px;
  margin: 4px 0 0;
}

.lifecycle-event dl > div {
  display: grid;
  grid-template-columns: 72px minmax(0, 1fr);
  gap: 8px;
  min-width: 0;
}

.lifecycle-event dt {
  color: var(--td-text-color-placeholder);
  font-size: 12px;
  line-height: 1.7;
}

.lifecycle-event dd {
  margin: 0;
  color: var(--td-text-color-secondary);
  font-size: 12px;
  line-height: 1.7;
  overflow-wrap: anywhere;
}

.lifecycle-events :deep(.t-pagination) {
  margin-top: 8px;
}

@media (max-width: 640px) {
  .lifecycle-head {
    align-items: center;
  }

  .lifecycle-events__tools {
    grid-template-columns: minmax(0, 1fr);
  }

  .lifecycle-event dl > div {
    grid-template-columns: 64px minmax(0, 1fr);
  }
}
</style>
