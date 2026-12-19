<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue';
import { useRouter } from 'vue-router';
import { NotificationIcon } from 'tdesign-icons-vue-next';
import { apiGet, apiPost } from '@/services/http';
import { toUserMessage } from '@/utils/user-message';
import EmptyState from './EmptyState.vue';
import ErrorState from './ErrorState.vue';

interface Notice {
  id: string;
  title: string;
  resourceName: string | null;
  kind: string;
  resourceCode: string | null;
  resourceId: string | null;
  readAt: string | null;
  createdAt: string;
}

interface NotificationList {
  items: Notice[];
  unread: number;
  total: number;
}

interface ReadAllResult {
  count: number;
  unread: number;
}

type UnknownRecord = Record<string, unknown>;

const PAGE_SIZE = 20;
const INVALID_RESPONSE_MESSAGE = '消息列表数据格式异常，请刷新重试';

function asRecord(value: unknown): UnknownRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;
}

function asDateString(value: unknown): string | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  return typeof value === 'string' && value.trim() ? value : null;
}

function asNullableString(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return asDateString(value);
  return typeof value === 'string' ? value : null;
}

function asCount(value: unknown, fallback: number): number {
  const count = typeof value === 'number' ? value : Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : fallback;
}

/**
 * The API currently returns { items, total, unread, page, pageSize }.
 * Also tolerate a wrapped data envelope so a proxy/interceptor version
 * mismatch produces a useful error/empty state instead of breaking Vue render.
 */
function normalizeNotificationList(value: unknown): NotificationList {
  let current: unknown = value;
  let source: UnknownRecord | null = null;
  let rawItems: unknown[] | null = null;

  for (let depth = 0; depth < 3; depth += 1) {
    if (Array.isArray(current)) {
      rawItems = current;
      break;
    }

    const record = asRecord(current);
    if (!record) break;

    if (Array.isArray(record.items)) {
      source = record;
      rawItems = record.items;
      break;
    }

    if (Array.isArray(record.records)) {
      source = record;
      rawItems = record.records;
      break;
    }

    if ('data' in record) {
      current = record.data;
      continue;
    }

    break;
  }

  if (!rawItems) throw new Error(INVALID_RESPONSE_MESSAGE);

  const items = rawItems.map((value): Notice | null => {
    const row = asRecord(value);
    if (!row) return null;

    const id = typeof row.id === 'string' ? row.id : '';
    const title = typeof row.title === 'string' ? row.title : '';
    const createdAt = asDateString(row.createdAt);
    if (!id || !title || !createdAt) return null;

    return {
      id,
      title,
      kind: typeof row.kind === 'string' ? row.kind : 'SYSTEM',
      resourceName: asNullableString(row.resourceName),
      resourceCode: asNullableString(row.resourceCode),
      resourceId: asNullableString(row.resourceId),
      readAt: asNullableString(row.readAt),
      createdAt,
    };
  });

  if (items.some((item) => item === null)) throw new Error(INVALID_RESPONSE_MESSAGE);

  const notices = items as Notice[];
  const fallbackUnread = notices.filter((notice) => !notice.readAt).length;

  return {
    items: notices,
    unread: asCount(source?.unread, fallbackUnread),
    total: asCount(source?.total, notices.length),
  };
}

const router = useRouter();
const visible = ref(false);
const items = ref<Notice[]>([]);
const unread = ref(0);
const total = ref(0);
const page = ref(1);
const loading = ref(false);
const markingAll = ref(false);
const error = ref('');
let timer: ReturnType<typeof setInterval> | undefined;
let latestLoadId = 0;

function formatCreatedAt(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '时间未知'
    : date.toLocaleString('zh-CN', { hour12: false });
}

async function load() {
  if (markingAll.value) return;
  const loadId = ++latestLoadId;
  loading.value = true;
  error.value = '';

  try {
    const response = await apiGet<unknown>('/notifications', {
      params: { page: page.value, pageSize: PAGE_SIZE },
      silent: true,
    });
    if (loadId !== latestLoadId) return;

    const data = normalizeNotificationList(response);
    items.value = data.items;
    unread.value = data.unread;
    total.value = data.total;
  } catch (cause) {
    if (loadId !== latestLoadId) return;
    error.value = toUserMessage(cause, '消息加载失败，请稍后重试');
  } finally {
    if (loadId === latestLoadId) loading.value = false;
  }
}

async function mark(ids: string[]) {
  if (!ids.length) return;

  try {
    await apiPost('/notifications/read', { ids });
    await load();
  } catch (cause) {
    error.value = toUserMessage(cause, '标记消息失败，请稍后重试');
  }
}

async function markAll() {
  if (markingAll.value || loading.value || unread.value === 0) return;

  markingAll.value = true;
  error.value = '';

  try {
    const result = await apiPost<ReadAllResult>('/notifications/read-all');
    const readAt = new Date().toISOString();
    items.value = items.value.map((notice) => (notice.readAt ? notice : { ...notice, readAt }));
    unread.value = asCount(result?.unread, 0);
  } catch (cause) {
    error.value = toUserMessage(cause, '全部标记已读失败，请稍后重试');
  } finally {
    markingAll.value = false;
  }
}

async function open(notice: Notice) {
  if (!notice.readAt) await mark([notice.id]);

  if (notice.resourceCode === 'approval' && notice.resourceId) {
    visible.value = false;
    await router.push('/approvals/detail/' + notice.resourceId);
    return;
  }

  const paths: Record<string, string> = {
    customer: '/crm/customers',
    lead: '/crm/leads',
    task: '/crm/tasks',
    opportunity: '/crm/opportunities',
    contract: '/finance/contracts',
    delivery: '/delivery',
    ticket: '/service/tickets',
    success: '/customer-success',
  };

  if (notice.resourceCode && notice.resourceId && paths[notice.resourceCode]) {
    visible.value = false;
    await router.push({
      path: paths[notice.resourceCode],
      query: { recordId: notice.resourceId },
    });
  }
}

function show() {
  visible.value = true;
  page.value = 1;
  void load();
}

function changePage(info: number | { current?: number }) {
  const nextPage = typeof info === 'number' ? info : info.current;
  if (typeof nextPage === 'number' && Number.isInteger(nextPage) && nextPage > 0) {
    page.value = nextPage;
  }
  void load();
}

onMounted(() => {
  void load();
  timer = setInterval(() => {
    if (document.visibilityState === 'visible') void load();
  }, 30000);
});

onBeforeUnmount(() => {
  latestLoadId += 1;
  if (timer) clearInterval(timer);
});
</script>

<template>
  <t-badge :count="unread" :max-count="99">
    <t-button variant="text" shape="square" aria-label="消息通知" @click="show">
      <NotificationIcon />
    </t-button>
  </t-badge>

  <t-drawer
    attach="body"
    v-model:visible="visible"
    header="消息通知"
    size="440px"
    :footer="false"
    :close-btn="true"
  >
    <div class="notice-panel">
      <div class="notice-toolbar">
        <span>{{ unread }} 条未读</span>
        <t-space>
          <t-button size="small" variant="text" :loading="loading" @click="load"> 刷新 </t-button>
          <t-button
            size="small"
            variant="text"
            :loading="markingAll"
            :disabled="markingAll || loading || unread === 0"
            @click="markAll"
          >
            全部标为已读
          </t-button>
        </t-space>
      </div>

      <div class="notice-content" :aria-busy="loading">
        <div
          v-if="loading && items.length === 0 && !error"
          class="notice-feedback"
          role="status"
          aria-live="polite"
        >
          <span class="notice-spinner" aria-hidden="true"></span>
          <span>正在加载消息…</span>
        </div>

        <ErrorState v-if="error" :message="error" @retry="load" />

        <div v-if="items.length > 0" class="notice-list">
          <button
            v-for="notice in items"
            :key="notice.id"
            class="notice-item"
            :class="{ 'notice-item--unread': !notice.readAt }"
            type="button"
            @click="open(notice)"
          >
            <strong>{{ notice.title }}</strong>
            <span v-if="notice.resourceName">{{ notice.resourceName }}</span>
            <time>{{ formatCreatedAt(notice.createdAt) }}</time>
            <span v-if="notice.resourceId">查看业务记录</span>
          </button>
        </div>

        <EmptyState
          v-else-if="!loading && !error"
          title="暂无消息"
          description="分配、到期与权限变化消息将在这里显示。"
        />

        <div v-if="loading && items.length > 0" class="notice-refreshing" role="status">
          正在更新消息…
        </div>
      </div>

      <t-pagination
        v-if="total > PAGE_SIZE"
        v-model:current="page"
        size="small"
        :page-size="PAGE_SIZE"
        :total="total"
        :show-page-size="false"
        @change="changePage"
      />
    </div>
  </t-drawer>
</template>

<style scoped>
.notice-panel {
  display: flex;
  min-height: 100%;
  flex-direction: column;
  gap: 14px;
}

.notice-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 2px;
  color: var(--td-text-color-secondary);
}

.notice-content {
  min-height: 120px;
  flex: 1;
}

.notice-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.notice-item {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  text-align: left;
  background: var(--td-bg-color-container);
  border: 1px solid var(--td-border-level-2-color);
  border-radius: 8px;
  padding: 14px 16px;
  cursor: pointer;
  color: var(--td-text-color-primary);
  font: inherit;
}

.notice-item strong {
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.notice-item--unread {
  border-left: 3px solid var(--td-brand-color);
  background: var(--td-brand-color-light);
}

.notice-item time {
  font-size: 12px;
  color: var(--td-text-color-secondary);
}

.notice-item span {
  font-size: 12px;
  color: var(--td-brand-color);
}

.notice-item:hover {
  border-color: var(--td-brand-color);
}

.notice-feedback,
.notice-refreshing {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 28px 12px;
  color: var(--td-text-color-secondary);
  font-size: 13px;
}

.notice-refreshing {
  padding: 10px 0;
  justify-content: flex-start;
}

.notice-spinner {
  width: 16px;
  height: 16px;
  border: 2px solid var(--td-brand-color-light);
  border-top-color: var(--td-brand-color);
  border-radius: 50%;
  animation: notice-spin 0.8s linear infinite;
}

@keyframes notice-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .notice-spinner {
    animation: none;
  }
}
</style>
