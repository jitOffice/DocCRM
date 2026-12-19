<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { toUserMessage } from '@/utils/user-message';
import {
  documentBindingsApi,
  type DocumentBusinessType,
  type JitwordStatus,
  type OnlineDocumentRow,
} from '@/services/documents';
import LocalDocumentsPanel from './LocalDocumentsPanel.vue';
import DocumentVersionsPanel from './DocumentVersionsPanel.vue';

const props = withDefaults(
  defineProps<{
    businessType: DocumentBusinessType;
    businessId: string;
    canManage: boolean;
    showLocalDocuments?: boolean;
  }>(),
  { showLocalDocuments: true },
);
const router = useRouter();
const route = useRoute();
const rows = ref<OnlineDocumentRow[]>([]);
const selectedId = ref('');
const selected = computed(() => rows.value.find((row) => row.id === selectedId.value));
const options = computed(() =>
  rows.value.map((row) => ({ value: row.id, label: row.originalName || row.name })),
);
const loading = ref(false);
const busy = ref(false);
const error = ref('');
const status = ref<JitwordStatus | null>(null);
let generation = 0;
let request = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let disposed = false;
let loadController: AbortController | undefined;
let actionController = new AbortController();
const validContext = computed(
  () =>
    ['lead', 'customer', 'opportunity', 'contract', 'ticket', 'delivery', 'success'].includes(
      props.businessType,
    ) &&
    typeof props.businessId === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(props.businessId),
);
let legacySelectionId =
  typeof route.query.documentAttachmentId === 'string' ? route.query.documentAttachmentId : '';

function selectionStorageKey(): string {
  return `doccrm:document-selection:${props.businessType}:${props.businessId}`;
}

function readStoredSelection(): string {
  try {
    return sessionStorage.getItem(selectionStorageKey()) || legacySelectionId;
  } catch {
    return legacySelectionId;
  }
}

function clearStoredSelection(expectedId?: string): void {
  try {
    const key = selectionStorageKey();
    if (!expectedId || sessionStorage.getItem(key) === expectedId) sessionStorage.removeItem(key);
  } catch {
    // Selection restoration is an enhancement; navigation must still work when storage is blocked.
  }
}

async function load() {
  if (disposed || !validContext.value) return;
  const token = generation;
  const currentRequest = ++request;
  loadController?.abort();
  const controller = new AbortController();
  loadController = controller;
  const businessType = props.businessType;
  const businessId = props.businessId;
  loading.value = true;
  error.value = '';
  clearTimeout(timer);
  try {
    const [result, currentStatus] = await Promise.all([
      documentBindingsApi.workspace(businessType, businessId, { signal: controller.signal }),
      documentBindingsApi.status({ signal: controller.signal }),
    ]);
    if (disposed || token !== generation || currentRequest !== request) return;
    rows.value = result.items.filter(
      (row) =>
        (row.isAttachment !== false || props.businessType !== 'customer') &&
        ['doc', 'docx'].includes(row.format),
    );
    const preferredId = readStoredSelection();
    if (preferredId && rows.value.some((row) => row.id === preferredId)) {
      selectedId.value = preferredId;
      clearStoredSelection(preferredId);
      legacySelectionId = '';
    } else if (preferredId) {
      clearStoredSelection(preferredId);
      legacySelectionId = '';
      if (!rows.value.some((row) => row.id === selectedId.value))
        selectedId.value = rows.value[0]?.id || '';
    } else if (!rows.value.some((row) => row.id === selectedId.value)) {
      selectedId.value = rows.value[0]?.id || '';
    }
    status.value = currentStatus;
    if (
      rows.value.some(
        (row) => row.onlineState === 'IMPORTING' || ['PENDING', 'PROCESSING'].includes(row.status),
      )
    )
      timer = setTimeout(() => void load(), 3000);
  } catch (cause) {
    if (
      !disposed &&
      !controller.signal.aborted &&
      token === generation &&
      currentRequest === request
    )
      error.value = toUserMessage(cause, '文档加载失败，请稍后重试。');
  } finally {
    if (
      !disposed &&
      !controller.signal.aborted &&
      token === generation &&
      currentRequest === request
    )
      loading.value = false;
  }
}

/**
 * 在当前浏览器窗口/标签页内整页导航到独立编辑页（不再弹出新的分离窗口）。
 * 只传标识、不传 ticket/密钥；导航后面板随路由卸载，返回时重新挂载并刷新状态。
 */
async function openSelected() {
  const row = selected.value;
  if (!row || busy.value || disposed || !validContext.value) return;
  const token = generation;
  error.value = '';

  // 1. 本地解析状态必须 READY，否则不跳转。
  if (row.status !== 'READY') {
    error.value = '文档正在准备中，请稍后重试。';
    return;
  }

  busy.value = true;
  try {
    // 2. 后端按精确 attachmentId 解析映射，得到 binding 与 importRequired；前端不自造 docId。
    let query: Record<string, string>;
    if (row.isAttachment === false && row.binding) {
      // 已有远程直连绑定（无本地附件）：docId 仍来自后端。
      query = {
        bindingId: row.binding.id,
        docId: row.binding.docId,
        businessType: props.businessType,
        businessId: props.businessId,
        name: row.originalName || row.name,
      };
    } else {
      const result = await documentBindingsApi.createFromLocalDocument(
        {
          localDocumentId: row.id,
          mode: 'NEW',
        },
        { signal: actionController.signal },
      );
      if (disposed || token !== generation) return;
      if (result.importRequired && row.permission !== 'EDIT') {
        error.value = '文档正在同步，请有编辑权限的用户完成首次同步后再试。';
        return;
      }
      query = {
        localDocumentId: row.id,
        businessType: props.businessType,
        businessId: props.businessId,
        name: result.source?.originalName || row.originalName || row.name,
      };
    }
    // 3. 在当前窗口整页导航到真实编辑页（只传标识，不传 ticket/密钥）。
    // 用 sessionStorage 暂存选中附件，返回时恢复选择，但不污染客户页 URL 和列表查询参数。
    try {
      sessionStorage.setItem(selectionStorageKey(), row.id);
    } catch {
      // Selection restoration is optional; editor navigation remains available.
    }
    await router.push({ name: 'jitword-editor', query });
  } catch (cause) {
    if (disposed || token !== generation) return;
    clearStoredSelection(row.id);
    if (token === generation)
      error.value = toUserMessage(cause, '当前文档暂时无法打开，请稍后重试。');
  } finally {
    if (token === generation) busy.value = false;
  }
}

onMounted(() => {
  // Clean the legacy URL parameter left by older editor launches while preserving
  // the selected attachment in session storage for the return trip.
  if (legacySelectionId) {
    const query = { ...route.query };
    delete query.documentAttachmentId;
    void router.replace({ query });
  }
});

watch(
  () => [props.businessType, props.businessId],
  () => {
    generation++;
    clearTimeout(timer);
    loadController?.abort();
    actionController.abort();
    actionController = new AbortController();
    status.value = null;
    error.value = '';
    loading.value = false;
    rows.value = [];
    selectedId.value = '';
    busy.value = false;
    void load();
  },
  { immediate: true, flush: 'sync' },
);
onBeforeUnmount(() => {
  disposed = true;
  loadController?.abort();
  actionController.abort();
  generation++;
  clearTimeout(timer);
});
</script>

<template>
  <div class="document-workspace">
    <LocalDocumentsPanel
      v-if="
        validContext &&
        showLocalDocuments !== false &&
        !['ticket', 'success'].includes(businessType)
      "
      :business-type="businessType"
      :business-id="businessId"
      :can-manage="canManage"
      @documents-changed="load"
    />
    <section class="online-collaboration" aria-label="在线编辑与文档版本">
      <h3>在线编辑与文档版本</h3>
      <t-alert v-if="error" theme="error" :message="error" />
      <t-alert
        v-if="status && !status.ticketIssuanceEnabled"
        theme="warning"
        message="在线文档服务暂时不可用，请稍后重试。"
      />
      <label for="collaboration-attachment">选择要编辑的文件</label>
      <t-select
        id="collaboration-attachment"
        v-model="selectedId"
        :options="options"
        :loading="loading"
        :disabled="busy"
        placeholder="选择已上传的 DOC/DOCX 文件"
        aria-label="选择要编辑的文件"
      />
      <p>
        当前{{ businessType === 'customer' ? '客户' : '业务记录' }}共有 {{ rows.length }} 个可编辑
        DOC/DOCX 附件
      </p>
      <p v-if="!loading && !rows.length">请先在本地文档资料中上传 DOC/DOCX 附件。</p>
      <div class="online-collaboration__actions">
        <t-button
          theme="primary"
          :loading="busy"
          :disabled="
            !selected || !status?.ticketIssuanceEnabled || selected.onlineState === 'IMPORTING'
          "
          @click="openSelected"
          >协同编辑</t-button
        >
      </div>
      <DocumentVersionsPanel
        v-if="selected?.binding"
        :key="selected.binding.id"
        :binding-id="selected.binding.id"
        :document-name="selected.originalName || selected.name"
        :can-manage="canManage"
      />
      <div v-else-if="selected" class="online-collaboration__version-empty">
        <strong>该附件尚未建立在线文档版本</strong>
        <span>首次点击「协同编辑」完成文档初始化后，保存时会自动生成正式版本。</span>
      </div>
    </section>
  </div>
</template>

<style scoped>
.document-workspace,
.online-collaboration {
  display: grid;
  gap: 16px;
  min-width: 0;
}
.online-collaboration {
  border-top: 1px solid var(--td-border-level-1-color);
  padding-top: 24px;
}
.online-collaboration__actions {
  display: flex;
  justify-content: flex-end;
}
h3 {
  margin: 0;
  font-size: 16px;
}
.online-collaboration__version-empty {
  display: grid;
  gap: 6px;
  padding: 18px 16px;
  border: 1px dashed var(--td-border-level-2-color);
  border-radius: var(--crm-radius-control, 8px);
  color: var(--td-text-color-secondary);
  font-size: 13px;
}
.online-collaboration__version-empty strong {
  color: var(--td-text-color-primary);
  font-weight: 500;
}
p {
  margin: 0;
  color: var(--td-text-color-secondary);
  font-size: 13px;
}
</style>
