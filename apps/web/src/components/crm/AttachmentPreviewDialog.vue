<script setup lang="ts">
/** Read-only Preview SDK; no editor, imports, save callbacks or version writes. */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { localDocumentsApi, type LocalDocument } from '@/services/local-documents';
import { ApiError } from '@/services/http';
import {
  ensurePreviewSdk,
  PREVIEW_SDK_EXTS,
  previewErrorMessage,
  previewProgressText,
  type PreviewSdkInstance,
} from '@/utils/preview-sdk';

const props = defineProps<{ document: LocalDocument }>();
const emit = defineEmits<{ close: [] }>();
const host = ref<HTMLElement>();
const state = ref<'loading' | 'ready' | 'error'>('loading');
const progress = ref('正在验证查看权限…');
const error = ref('');
const imageUrl = ref('');
const title = ref('');
const displayVersion = ref(props.document.version);
const label = computed(
  () => `${title.value || props.document.originalName} · 版本 ${displayVersion.value} · 只读预览`,
);
let preview: PreviewSdkInstance | null = null;
let generation = 0;
let controller: AbortController | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

function release() {
  controller?.abort();
  controller = undefined;
  clearTimeout(timer);
  if (preview) {
    try {
      preview.destroy();
    } catch {
      /* Already disposed. */
    }
    preview = null;
  }
  if (imageUrl.value) URL.revokeObjectURL(imageUrl.value);
  imageUrl.value = '';
  host.value?.replaceChildren();
}

function close() {
  ++generation;
  release();
  emit('close');
}

// The SDK has optional editor/upload controls; keep this host restricted to its authorized file.
function blockSourceChange(event: Event) {
  if (
    event.target instanceof Element &&
    event.target.closest('.online-editor-link, .upload-file-button, input[type="file"]')
  ) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}
function escape(event: KeyboardEvent) {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  event.stopImmediatePropagation();
  close();
}
onMounted(() => window.addEventListener('keydown', escape, true));

function requestMessage(cause: unknown) {
  if (cause instanceof ApiError) {
    if (cause.status === 401) return '登录状态已失效，请重新登录后预览';
    if (cause.status === 403) return '没有查看此附件的权限';
    if (cause.status === 404) return '文件不存在或您没有查看权限，请刷新列表后重试';
    if (cause.status === 410) return '预览凭证已过期，请点击重试重新获取';
    if (cause.status === 409) return '文件或版本信息已变化，请刷新列表后重试';
    if (cause.status === 415)
      return '文件格式不支持在线预览或内容不完整，请下载原始附件查看；旧版 DOC 请另存为 DOCX 后上传';
    if (cause.status === 0) return '网络连接异常，请检查网络后重试';
  }
  return '预览加载失败，请检查网络后重试，或下载原始附件查看';
}

async function boot() {
  const current = ++generation;
  release();
  state.value = 'loading';
  error.value = '';
  progress.value = '正在验证查看权限…';
  controller = new AbortController();
  const signal = controller.signal;
  const fail = (message: string) => {
    if (current !== generation) return;
    state.value = 'error';
    error.value = message;
    progress.value = '';
    release();
  };
  timer = setTimeout(() => fail('预览加载超时，请检查网络后重试'), 60000);
  try {
    const auth = await localDocumentsApi.previewAuthorization(props.document, signal);
    if (current !== generation || signal.aborted) return;
    title.value = auth.document.originalName;
    displayVersion.value = auth.document.version;
    progress.value = '正在读取文件…';
    const blob = await localDocumentsApi.previewFile(auth.document.id, auth.token, signal);
    if (current !== generation || signal.aborted) return;
    if (auth.document.delivery === 'image') {
      imageUrl.value = URL.createObjectURL(new Blob([blob], { type: auth.document.mimeType }));
      // Success is reported only by the image load event.
      return;
    }
    progress.value = '正在加载预览引擎…';
    const sdk = await ensurePreviewSdk(auth.sdkUrl);
    if (current !== generation || signal.aborted) return;
    await nextTick();
    if (!host.value) {
      fail('预览区域初始化失败，请关闭后重试');
      return;
    }
    preview = sdk.createFilePreview(host.value, {
      toolbar: true,
      dropzone: false,
      formats: [...PREVIEW_SDK_EXTS],
      onReady: () => {
        if (current !== generation || state.value === 'error') return;
        clearTimeout(timer);
        progress.value = '';
        state.value = 'ready';
      },
      onProgress: (info) => {
        if (current === generation && state.value !== 'error')
          progress.value = previewProgressText(info);
      },
      onError: (cause) => fail(previewErrorMessage(cause)),
    });
    progress.value = '正在渲染文档…';
    await preview.open(blob, auth.document.originalName);
    // onReady is the SDK's render-success event. Resolving open alone is not success.
  } catch (cause) {
    if (current === generation && !signal.aborted) fail(requestMessage(cause));
  }
}
function imageReady() {
  clearTimeout(timer);
  state.value = 'ready';
  progress.value = '';
}
watch(
  () => props.document.id,
  () => void boot(),
  { immediate: true, flush: 'post' },
);
onBeforeUnmount(() => {
  window.removeEventListener('keydown', escape, true);
  ++generation;
  release();
});
</script>

<template>
  <t-dialog
    attach="body"
    :visible="true"
    :header="label"
    mode="full-screen"
    :dialog-style="{ display: 'flex', flexDirection: 'column' }"
    dialog-class-name="attachment-preview-dialog"
    :footer="false"
    :prevent-scroll-through="true"
    :close-on-overlay-click="false"
    :close-on-esc-keydown="true"
    destroy-on-close
    @close="close"
  >
    <section class="attachment-preview" aria-label="附件只读预览" :aria-busy="state === 'loading'">
      <div v-if="state === 'error'" class="attachment-preview__error" role="alert">
        <t-alert theme="error" :message="error" />
        <t-button @click="boot">重试</t-button>
      </div>
      <div v-else-if="state === 'loading'" class="attachment-preview__loading" role="status">
        <t-loading size="small" />{{ progress }}
      </div>
      <p v-else class="attachment-preview__success" role="status">文档加载成功 · 只读预览</p>
      <img
        v-if="imageUrl"
        :src="imageUrl"
        :alt="title"
        class="attachment-preview__image"
        @load="imageReady"
        @error="
          state = 'error';
          error = '图片加载失败，请重试或下载原始附件查看';
          release();
        "
      />
      <div
        ref="host"
        v-show="state !== 'error' && !imageUrl"
        class="attachment-preview__host"
        @click.capture="blockSourceChange"
        @drop.capture.prevent.stop
        @dragover.capture.prevent
      ></div>
    </section>
  </t-dialog>
</template>

<style scoped>
/* Actual Preview SDK 0.1.0 toolbar classes, verified from its bundle. */
.attachment-preview__host :deep(.online-editor-link),
.attachment-preview__host :deep(.upload-file-button),
.attachment-preview__host :deep(input[type='file']) {
  display: none !important;
  pointer-events: none !important;
}

.attachment-preview {
  position: relative;
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
}
.attachment-preview__host {
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
  overflow: auto;
  overscroll-behavior: contain;
}
.attachment-preview__loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 12px;
  flex-shrink: 0;
  color: var(--td-text-color-secondary);
}
.attachment-preview__success {
  margin: 0 0 8px;
  color: var(--td-text-color-secondary);
  font-size: 12px;
}
.attachment-preview__error {
  display: grid;
  gap: 16px;
  justify-items: start;
}
.attachment-preview__image {
  display: block;
  max-width: 100%;
  max-height: 100%;
  min-height: 0;
  object-fit: contain;
  flex: 1 1 auto;
}

/* TDesign's full-screen dialog is teleported to body. Keep its title/close
   row fixed and give the SDK host every remaining pixel of the viewport. */
:global(.attachment-preview-dialog) {
  box-sizing: border-box;
  width: 100% !important;
  padding: 0 !important;
  height: 100vh !important;
  height: 100dvh !important;
  max-height: 100vh !important;
  max-height: 100dvh !important;
  border: 0;
  border-radius: 0;
}
:global(.attachment-preview-dialog .t-dialog__header--fullscreen) {
  flex: 0 0 var(--td-comp-size-xxxl);
  justify-content: space-between;
}
:global(.attachment-preview-dialog .t-dialog__header--fullscreen .t-dialog__header-content) {
  justify-content: flex-start;
}
:global(.attachment-preview-dialog .t-dialog__body--fullscreen--without-footer) {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  height: auto !important;
  max-height: none !important;
  min-height: 0;
  padding: 16px 20px;
  overflow: hidden;
}
@media (max-width: 680px) {
  :global(.attachment-preview-dialog .t-dialog__body--fullscreen--without-footer) {
    padding: 8px;
  }
}
</style>
