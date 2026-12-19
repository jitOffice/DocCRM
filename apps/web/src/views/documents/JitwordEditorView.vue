<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { onBeforeRouteLeave, useRoute } from 'vue-router';
import { useJitwordEditor } from '@/composables/useJitwordEditor';
import { toUserMessage } from '@/utils/user-message';
import {
  documentBindingsApi,
  type BusinessDocumentBinding,
  type DocumentBusinessType,
  type LocalDocumentImportSource,
} from '@/services/documents';

const route = useRoute();
// 两种打开方式都以后端为准解析 documentId：
// 1) localDocumentId——本地附件路径，每次现场用精确 attachmentId 重新映射（不缓存/不自造 docId）；
// 2) bindingId+docId——已有的远程直连绑定（无本地附件），docId 仍来自后端。
const localDocumentId = String(route.query.localDocumentId || '');
const bindingId = String(route.query.bindingId || '');
const docId = String(route.query.docId || '');
const name = String(route.query.name || '协同文档');
const blocking = ref('');
const docTitle = ref(name);

const controller = useJitwordEditor();
const {
  host,
  loading,
  importing,
  error,
  permission,
  connectionState,
  saveState,
  collaborationState,
  snapshotStatus,
  snapshotRequest,
  snapshotBusy,
  crmSaveBusy,
  canSaveToCrm,
  saveToCrm,
  importFinished,
} = controller;

const isInitializing = computed(
  () => controller.importFinished !== undefined && loading.value && !importFinished.value,
);
const saveUnavailableHint = computed(() => {
  if (permission.value !== 'EDIT' || canSaveToCrm.value) return '';
  if (importing.value) return '附件正在初始化，完成后即可保存入库';
  return '在线文档连接完成后即可保存入库';
});

onBeforeRouteLeave(async () => {
  if (!controller.hasUnpersistedChanges()) return true;
  const shouldSave = window.confirm('当前文档有尚未入库的修改，是否先保存并入库后再离开？');
  if (!shouldSave) return false;
  const persisted = await controller.saveBeforeLeave();
  if (!persisted) {
    window.alert('当前修改尚未成功入库，请检查页面上的保存提示后重试。');
    return false;
  }
  return true;
});

async function boot() {
  if (!localDocumentId && !(bindingId && docId)) {
    blocking.value = '缺少文档标识，请返回客户详情重新选择附件。';
    return;
  }
  try {
    const status = await documentBindingsApi.status();
    if (!status.ticketIssuanceEnabled) {
      blocking.value = '在线文档服务暂时不可用，请稍后重试。';
      return;
    }
    let binding: BusinessDocumentBinding;
    let source: LocalDocumentImportSource | null = null;
    let importRequired = false;
    if (localDocumentId) {
      const result = await documentBindingsApi.createFromLocalDocument({
        localDocumentId,
        mode: 'NEW',
      });
      binding = result.binding;
      source = result.source;
      importRequired = result.importRequired;
      docTitle.value = result.source?.originalName || name;
    } else {
      binding = { id: bindingId, docId, name } as BusinessDocumentBinding;
    }
    const access = await documentBindingsApi.getPermission(binding.id);
    if (!access.canView) {
      blocking.value = '当前账号没有查看该文档的权限。';
      return;
    }
    if (importRequired) {
      if (access.permission !== 'EDIT') {
        blocking.value = '文档正在同步，请有编辑权限的用户完成首次同步后再试。';
        return;
      }
    } else {
      source = null;
    }
    controller.start(binding, status, source);
  } catch (cause) {
    blocking.value = toUserMessage(cause, '在线文档初始化失败，请联系管理员或稍后重试。');
  }
}

function businessLabel(type: unknown): string {
  return type === 'customer' ? '客户' : '业务记录';
}
const businessType = (route.query.businessType as DocumentBusinessType) || 'customer';

onMounted(() => {
  void boot();
});
</script>

<template>
  <div class="jitword-page">
    <header class="jitword-page__head">
      <div>
        <h2 class="jitword-page__title">{{ docTitle }}</h2>
        <p class="jitword-page__sub">
          {{ connectionState || '正在准备在线文档' }}
          <span v-if="permission === 'EDIT'" class="tag tag--edit">可编辑</span>
          <span v-else-if="permission === 'READ'" class="tag tag--read">只读查看</span>
        </p>
      </div>
      <div class="jitword-page__actions">
        <button
          v-if="permission === 'EDIT'"
          class="btn btn--primary jitword-page__save"
          type="button"
          data-testid="crm-save-to-library"
          :title="saveUnavailableHint || '保存当前在线文档并生成 CRM 正式版本'"
          aria-label="保存入库"
          :disabled="!canSaveToCrm || crmSaveBusy || snapshotBusy || importing"
          :aria-busy="crmSaveBusy || snapshotBusy"
          @click="saveToCrm"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M4 3.75h13.2L20.25 6.8v13.45H3.75V3.75H4Z"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linejoin="round"
            />
            <path
              d="M7 3.9v5.35h9.8V4M7.1 20v-7.1h9.8V20"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linejoin="round"
            />
            <path
              d="M9.3 15.1h5.4"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
            />
          </svg>
          <span>{{ crmSaveBusy || snapshotBusy ? '正在保存入库' : '保存入库' }}</span>
        </button>
        <span v-if="saveUnavailableHint" class="jitword-page__save-hint" role="status">
          {{ saveUnavailableHint }}
        </span>
        <button
          v-if="error"
          class="btn"
          data-testid="jitword-reconnect"
          @click="controller.reconnect()"
        >
          重新连接
        </button>
      </div>
    </header>

    <div class="jitword-page__status" role="status" aria-live="polite">
      <span v-if="snapshotRequest?.version" class="tag tag--read"
        >CRM V{{ snapshotRequest.version }}</span
      >
      <span>{{ saveState }}</span>
      <span>{{ snapshotStatus }}</span>
      <span>{{ collaborationState }}</span>
      <span v-if="importing">正在导入文档…</span>
    </div>

    <p v-if="blocking" class="jitword-page__alert jitword-page__alert--error">
      {{ blocking }}
      <a class="jitword-page__link" href="/documents">返回文档资料库</a>
    </p>
    <p v-else-if="error" class="jitword-page__alert jitword-page__alert--error">{{ error }}</p>

    <div
      v-if="!blocking"
      class="jitword-page__stage"
      :class="{ 'is-initializing': loading && !importFinished }"
    >
      <!-- 厂商 SDK 独占的挂载容器：内部不得有 Vue 渲染的 v-if/v-for 子节点，
           否则 JitWord createEditor 重建此 DOM 后，Vue 的注释占位锚点父节点会变 null，
           切换 loading 时触发 insertBefore(null) 崩溃。加载态作为兄弟节点放在 stage 内。 -->
      <div ref="host" class="jitword-page__canvas"></div>
      <div v-if="loading && !importFinished" class="jitword-page__loading">
        <span>{{ isInitializing ? '正在准备在线文档……' : '正在安全连接协同文档…' }}</span>
      </div>
    </div>

    <p class="jitword-page__hint">
      本文档为{{ businessLabel(businessType) }}「{{ docTitle }}」的在线协同编辑页；权限由 DocCRM
      业务权限实时判定。
    </p>
  </div>
</template>

<style scoped>
.jitword-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 100vh;
  padding: 16px 20px;
  background: var(--td-bg-color-page);
  box-sizing: border-box;
}
.jitword-page__head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  flex-wrap: wrap;
}
.jitword-page__title {
  margin: 0;
  font-size: 20px;
}
.jitword-page__sub {
  margin: 4px 0 0;
  color: var(--td-text-color-secondary);
  font-size: 13px;
}
.jitword-page__actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.btn {
  padding: 6px 14px;
  border: 1px solid var(--td-border-level-2-color);
  border-radius: var(--crm-radius-control, 6px);
  background: var(--td-bg-color-container);
  color: var(--td-text-color-primary);
  cursor: pointer;
  font-size: 13px;
}
.btn:disabled {
  opacity: 0.6;
  cursor: default;
}
.btn--primary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 36px;
  padding-inline: 14px;
  border-color: var(--td-brand-color);
  background: var(--td-brand-color);
  color: #fff;
  font-weight: 600;
}
.btn--primary:hover:not(:disabled) {
  border-color: var(--td-brand-color-hover, var(--td-brand-color));
  background: var(--td-brand-color-hover, var(--td-brand-color));
}
.jitword-page__save svg {
  width: 16px;
  height: 16px;
  flex: none;
}
.jitword-page__save-hint {
  align-self: center;
  color: var(--td-text-color-secondary);
  font-size: 12px;
}
.tag {
  display: inline-block;
  margin-left: 8px;
  padding: 2px 10px;
  border-radius: 10px;
  font-size: 12px;
}
.tag--edit {
  background: var(--crm-brand-soft, #e8f3ff);
  color: var(--td-brand-color);
}
.tag--read {
  background: var(--crm-neutral-soft, #f2f3f5);
  color: var(--td-text-color-secondary);
}
.jitword-page__status {
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
  color: var(--td-text-color-secondary);
  font-size: 13px;
}
.jitword-page__alert {
  margin: 0;
  padding: 12px 16px;
  border-radius: 6px;
}
.jitword-page__alert--error {
  background: var(--td-error-color-1, #fef0f0);
  color: var(--td-error-color, #d54941);
}
.jitword-page__link {
  margin-left: 12px;
  color: var(--td-brand-color);
}
.jitword-page__stage {
  position: relative;
  flex: 1;
  width: 100%;
  min-height: 560px;
  border: 1px solid var(--td-border-level-2-color);
  border-radius: 8px;
  background: var(--td-bg-color-container);
  overflow: hidden;
}
.jitword-page__canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.jitword-page__stage.is-initializing :deep(iframe) {
  visibility: hidden;
  pointer-events: none;
}
.jitword-page__loading {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--td-text-color-secondary);
  background: var(--td-bg-color-container);
}
.jitword-page__history {
  display: grid;
  gap: 12px;
  padding: 18px;
  border: 1px solid var(--td-border-level-2-color);
  border-radius: 8px;
  background: var(--td-bg-color-container);
}
.jitword-page__history h3 {
  margin: 0;
  font-size: 16px;
}
.jitword-page__hint {
  margin: 0;
  color: var(--td-text-color-secondary);
  font-size: 12px;
}
</style>
