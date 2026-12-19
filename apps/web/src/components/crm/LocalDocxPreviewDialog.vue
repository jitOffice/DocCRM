<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { renderAsync } from 'docx-preview';
import { localDocumentsApi } from '@/services/local-documents';

const visible = defineModel<boolean>('visible', { default: false });
const props = defineProps<{
  documentId: string | null;
  documentName: string;
  version: number;
}>();

const body = ref<HTMLDivElement | null>(null);
const styles = ref<HTMLDivElement | null>(null);
const loading = ref(false);
const error = ref('');
let request = 0;

function clearPreview() {
  body.value?.replaceChildren();
  styles.value?.replaceChildren();
}

async function loadPreview() {
  const token = ++request;
  if (!visible.value || !props.documentId) return;
  loading.value = true;
  error.value = '';
  await nextTick();
  clearPreview();
  try {
    const file = await localDocumentsApi.file(props.documentId);
    if (token !== request || !visible.value) return;
    if (!body.value || !styles.value) throw new Error('预览区域尚未准备好');
    await renderAsync(file, body.value, styles.value, {
      className: 'docx-preview',
      inWrapper: true,
      ignoreWidth: false,
      ignoreHeight: false,
      ignoreFonts: false,
      breakPages: true,
      renderHeaders: true,
      renderFooters: true,
      renderFootnotes: true,
      renderEndnotes: true,
      renderComments: false,
      renderChanges: false,
      renderAltChunks: false,
      useBase64URL: true,
    });
    if (token !== request || !visible.value) return;
  } catch {
    if (token === request) error.value = '原始文档暂时无法预览，请检查文档状态或稍后重试';
  } finally {
    if (token === request) loading.value = false;
  }
}

watch(
  () => [visible.value, props.documentId] as const,
  ([isVisible]) => {
    if (isVisible) void loadPreview();
    else {
      request += 1;
      loading.value = false;
      clearPreview();
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  request += 1;
  clearPreview();
});
</script>

<template>
  <t-dialog
    :visible="visible"
    :header="documentName || '原始 DOCX 文档'"
    width="min(1120px, 96vw)"
    :footer="false"
    :close-on-overlay-click="false"
    @close="visible = false"
  >
    <section class="local-docx-preview">
      <div class="local-docx-preview__toolbar">
        <span>原始附件 · 第 {{ version }} 版 · 只读预览</span>
        <span>此处展示上传文件，不会修改 JitWord 正文</span>
      </div>
      <t-alert v-if="error" theme="error" :message="error" />
      <div v-if="loading" class="local-docx-preview__loading">
        <t-loading size="large" />
        <span>正在读取原始 DOCX 文档…</span>
      </div>
      <div v-show="!loading && !error" class="local-docx-preview__scroll">
        <div ref="styles" class="local-docx-preview__styles"></div>
        <div ref="body" class="local-docx-preview__body"></div>
      </div>
    </section>
  </t-dialog>
</template>

<style scoped>
.local-docx-preview {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.local-docx-preview__toolbar {
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 16px;
  padding: 12px 14px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 8px;
  background: var(--crm-neutral-soft);
  color: var(--td-text-color-secondary);
  font-size: 12px;
}
.local-docx-preview__scroll {
  max-height: min(72vh, 900px);
  min-height: 420px;
  overflow: auto;
  padding: 12px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 8px;
  background: #eef1f5;
}
.local-docx-preview__styles {
  display: contents;
}
.local-docx-preview__body {
  min-width: 0;
}
.local-docx-preview__body :deep(.docx-wrapper) {
  padding: 18px 0;
  background: transparent;
}
.local-docx-preview__body :deep(.docx) {
  margin: 0 auto 16px;
  box-shadow: 0 2px 12px rgb(15 23 42 / 10%);
}
.local-docx-preview__loading {
  min-height: 420px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 12px;
  color: var(--td-text-color-secondary);
}
@media (max-width: 640px) {
  .local-docx-preview__scroll {
    max-height: 68vh;
    min-height: 360px;
    padding: 6px;
  }
}
</style>
