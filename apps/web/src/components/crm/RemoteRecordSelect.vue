<script setup lang="ts">
import { toUserMessage } from '@/utils/user-message';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

interface RemoteOption {
  value: string;
  label: string;
}

const value = defineModel<string>({ default: '' });
const props = defineProps<{
  scopeKey: string;
  loadPage: (q: string, page: number) => Promise<{ items: RemoteOption[]; total: number }>;
  placeholder?: string;
  disabled?: boolean;
  selectedLabel?: string;
  emptyText?: string;
}>();

const options = ref<RemoteOption[]>([]);
const page = ref(1);
const total = ref(0);
const busy = ref(false);
const error = ref('');
const query = ref('');
const selected = ref<RemoteOption | null>(null);
let generation = 0;

const hasMore = computed(() => options.value.length < total.value);
const visibleOptions = computed(() =>
  value.value && !options.value.some((option) => option.value === value.value)
    ? [
        selected.value?.value === value.value
          ? selected.value
          : { value: value.value, label: props.selectedLabel || '已关联记录' },
        ...options.value,
      ]
    : options.value,
);
const panelBottomContent = computed(() => {
  if (error.value) return '加载失败，可在下方重试';
  if (busy.value && options.value.length) return '正在加载更多…';
  if (hasMore.value) return '继续向下滚动加载更多';
  return undefined;
});

function mergeOptions(current: RemoteOption[], incoming: RemoteOption[]): RemoteOption[] {
  const merged = new Map(current.map((option) => [option.value, option]));
  for (const option of incoming) {
    if (!merged.has(option.value)) merged.set(option.value, option);
  }
  return [...merged.values()];
}

function syncSelected(items: RemoteOption[]): void {
  if (!value.value) {
    selected.value = null;
    return;
  }
  const option = items.find((item) => item.value === value.value);
  if (option) {
    selected.value = option;
    return;
  }
  selected.value = {
    value: value.value,
    label:
      props.selectedLabel ||
      (selected.value?.value === value.value ? selected.value.label : '已关联记录'),
  };
}

async function loadFirstPage(): Promise<void> {
  const request = ++generation;
  page.value = 1;
  options.value = [];
  total.value = 0;
  busy.value = true;
  error.value = '';
  try {
    const result = await props.loadPage(query.value, 1);
    if (request !== generation) return;
    options.value = mergeOptions([], result.items);
    total.value = result.items.length ? Math.max(0, result.total) : 0;
    syncSelected(options.value);
  } catch (cause) {
    if (request === generation) error.value = toUserMessage(cause, '候选加载失败');
  } finally {
    if (request === generation) busy.value = false;
  }
}

async function loadNextPage(): Promise<void> {
  if (busy.value || !hasMore.value) return;
  const request = generation;
  const nextPage = page.value + 1;
  busy.value = true;
  error.value = '';
  try {
    const result = await props.loadPage(query.value, nextPage);
    if (request !== generation) return;
    const merged = mergeOptions(options.value, result.items);
    const addedCount = merged.length - options.value.length;
    options.value = merged;
    page.value = nextPage;
    total.value = Math.max(0, result.total);
    syncSelected(options.value);

    // Stop if the server returns an empty/duplicate page; otherwise the scroll
    // event could keep requesting pages that can never add another option.
    if (!result.items.length || !addedCount) total.value = options.value.length;
  } catch (cause) {
    if (request === generation) error.value = toUserMessage(cause, '更多候选加载失败');
  } finally {
    if (request === generation) busy.value = false;
  }
}

function handleScrollToBottom(): void {
  void loadNextPage();
}

function retry(): void {
  if (options.value.length) void loadNextPage();
  else void loadFirstPage();
}

function search(text: string): void {
  if (text === query.value) return;
  query.value = text;
  void loadFirstPage();
}

watch(
  () => props.scopeKey,
  () => {
    query.value = '';
    void loadFirstPage();
  },
);
watch(
  () => [value.value, props.selectedLabel],
  () => syncSelected(options.value),
);
onMounted(() => void loadFirstPage());
onBeforeUnmount(() => {
  generation++;
});
</script>
<template>
  <div class="remote-select">
    <t-select
      v-model="value"
      :disabled="disabled"
      :options="visibleOptions"
      :loading="busy"
      loading-text="正在加载候选…"
      filterable
      :filter="() => true"
      clearable
      :placeholder="placeholder || '输入名称远程搜索'"
      :panel-bottom-content="panelBottomContent"
      :popup-props="{ onScrollToBottom: handleScrollToBottom }"
      @search="search"
    />
    <div v-if="error" class="remote-select__error">
      <t-alert theme="error" :message="error" />
      <t-button size="small" variant="text" @click="retry">重试加载</t-button>
    </div>
    <p v-if="busy" class="remote-select__status">
      {{ options.length ? '正在加载更多…' : '正在加载候选…' }}
    </p>
    <p v-if="!busy && !options.length && !error" class="remote-select__empty">
      {{ emptyText || '暂无符合当前权限与业务关系的记录' }}
    </p>
  </div>
</template>
<style scoped>
.remote-select {
  width: 100%;
}
.remote-select__error {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
}
.remote-select__error :deep(.t-alert) {
  flex: 1;
  min-width: 0;
}
.remote-select__status,
.remote-select__empty {
  margin: 6px 0 0;
  color: var(--td-text-color-secondary);
  font-size: 12px;
}
</style>
