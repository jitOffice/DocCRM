<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { renderAsync } from 'docx-preview';
import { snapshotsApi, type BusinessComment, type Snapshot } from '@/services/document-snapshots';

const props = defineProps<{
  bindingId: string;
  documentName: string;
  canManage: boolean;
}>();

const items = ref<Snapshot[]>([]);
const loading = ref(false);
const error = ref('');
const success = ref('');
const detailVisible = ref(false);
const detailLoading = ref(false);
const detailError = ref('');
const selectedDetail = ref<(Snapshot & { text: string }) | null>(null);
const comments = ref<BusinessComment[]>([]);
const compareFrom = ref('');
const changes = ref<{ type: string; text: string }[]>([]);
const commentBody = ref('');
const quote = ref('');
const quoteStart = ref(0);
const parentId = ref<string | undefined>();
const actionBusy = ref(false);
const detailTextRoot = ref<HTMLDivElement | null>(null);
const highlight = ref<{ start: number; end: number } | null>(null);

const previewVisible = ref(false);
const previewLoading = ref(false);
const previewError = ref('');
const previewTitle = ref('');
const previewVersion = ref(0);
const previewBody = ref<HTMLDivElement | null>(null);
const previewStyles = ref<HTMLDivElement | null>(null);

let listRequest = 0;
let detailRequest = 0;
let previewRequest = 0;
let disposed = false;
let listController: AbortController | undefined;

async function load() {
  if (disposed) return;
  listController?.abort();
  const controller = new AbortController();
  listController = controller;
  const request = ++listRequest;
  loading.value = true;
  error.value = '';
  try {
    const result = await snapshotsApi.list(props.bindingId, { signal: controller.signal });
    if (disposed || request !== listRequest) return;
    items.value = result.items;
  } catch {
    if (!disposed && request === listRequest) {
      items.value = [];
      error.value = '文档版本暂时无法加载，请检查访问权限后重试';
    }
  } finally {
    if (!disposed && request === listRequest) loading.value = false;
  }
}

function sourceLabel(source: string): string {
  if (source === 'SERVER_EXPORT_VERIFIED' || source === 'EDITOR_CONTENT_RENDERED')
    return '在线编辑自动入库';
  if (source === 'CRM_RESTORE') return '历史版本恢复';
  return '正式文档入库';
}

function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '—';
  if (value < 1024) return value + ' B';
  if (value < 1024 * 1024) return (value / 1024).toFixed(1) + ' KB';
  return (value / (1024 * 1024)).toFixed(2) + ' MB';
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('zh-CN', { hour12: false });
}

async function openDetail(row: Snapshot) {
  const request = ++detailRequest;
  detailVisible.value = true;
  detailLoading.value = true;
  detailError.value = '';
  success.value = '';
  selectedDetail.value = null;
  comments.value = [];
  changes.value = [];
  compareFrom.value = '';
  quote.value = '';
  commentBody.value = '';
  parentId.value = undefined;
  highlight.value = null;
  try {
    const [detail, commentResult] = await Promise.all([
      snapshotsApi.detail(props.bindingId, row.id),
      snapshotsApi.comments(props.bindingId, row.id),
    ]);
    if (disposed || request !== detailRequest || !detailVisible.value) return;
    selectedDetail.value = detail;
    comments.value = commentResult.items;
  } catch {
    if (!disposed && request === detailRequest)
      detailError.value = '正文读取失败，请检查访问权限或联系管理员核对文件完整性';
  } finally {
    if (!disposed && request === detailRequest) detailLoading.value = false;
  }
}

async function compare() {
  if (!selectedDetail.value || !compareFrom.value || compareFrom.value === selectedDetail.value.id)
    return;
  try {
    const result = await snapshotsApi.diff(
      props.bindingId,
      compareFrom.value,
      selectedDetail.value.id,
    );
    if (!disposed) changes.value = result.changes;
  } catch {
    if (!disposed) detailError.value = '版本比较未完成，请重新选择有权查看的正文版本';
  }
}

async function restore() {
  if (!props.canManage || !selectedDetail.value || actionBusy.value) return;
  if (
    !window.confirm(
      '将历史正文恢复为一个新的 CRM 正式版本。在线编辑器中的正文不会被修改。是否继续？',
    )
  )
    return;
  actionBusy.value = true;
  detailError.value = '';
  success.value = '';
  try {
    await snapshotsApi.restore(
      props.bindingId,
      selectedDetail.value.id,
      items.value.find((item) => item.current)?.version || items.value[0]?.version || 0,
    );
    await load();
    success.value = '已生成新的 CRM 正式版本；在线编辑器正文保持不变';
    detailVisible.value = false;
  } catch {
    if (!disposed) detailError.value = '恢复未完成，当前版本或访问权限可能已变化，请刷新后重试';
  } finally {
    if (!disposed) actionBusy.value = false;
  }
}

function selectQuote() {
  if (!props.canManage) return;
  const selection = window.getSelection();
  const root = detailTextRoot.value;
  if (!selection?.rangeCount || !root) return;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return;
  const prefix = range.cloneRange();
  prefix.selectNodeContents(root);
  prefix.setEnd(range.startContainer, range.startOffset);
  quote.value = selection.toString().slice(0, 500);
  quoteStart.value = prefix.toString().length;
  parentId.value = undefined;
}

function locate(comment: BusinessComment) {
  if (
    !selectedDetail.value ||
    selectedDetail.value.text.slice(comment.start, comment.start + comment.quote.length) !==
      comment.quote
  ) {
    detailError.value = '该批注对应的原文无法定位';
    return;
  }
  highlight.value = { start: comment.start, end: comment.start + comment.quote.length };
  detailTextRoot.value?.scrollIntoView?.({ block: 'center' });
}

function reply(comment: BusinessComment) {
  quote.value = comment.quote;
  quoteStart.value = comment.start;
  parentId.value = comment.id;
  commentBody.value = '';
}

async function submitComment() {
  if (
    !props.canManage ||
    !selectedDetail.value ||
    !quote.value ||
    !commentBody.value.trim() ||
    actionBusy.value
  )
    return;
  actionBusy.value = true;
  detailError.value = '';
  try {
    await snapshotsApi.comment(props.bindingId, {
      snapshotId: selectedDetail.value.id,
      quote: quote.value,
      start: quoteStart.value,
      body: commentBody.value.trim(),
      parentId: parentId.value,
    });
    const result = await snapshotsApi.comments(props.bindingId, selectedDetail.value.id);
    if (disposed) return;
    comments.value = result.items;
    quote.value = '';
    quoteStart.value = 0;
    parentId.value = undefined;
    commentBody.value = '';
  } catch {
    if (!disposed) detailError.value = '批注未保存，请确认原文、业务编辑权限及访问状态';
  } finally {
    if (!disposed) actionBusy.value = false;
  }
}

function clearPreview() {
  previewBody.value?.replaceChildren();
  previewStyles.value?.replaceChildren();
}

async function preview(row: Snapshot) {
  const request = ++previewRequest;
  previewVisible.value = true;
  previewLoading.value = true;
  previewError.value = '';
  previewTitle.value = props.documentName;
  previewVersion.value = row.version;
  await nextTick();
  clearPreview();
  try {
    const file = await snapshotsApi.file(props.bindingId, row.id);
    if (disposed || request !== previewRequest || !previewVisible.value) return;
    if (!previewBody.value || !previewStyles.value) throw new Error('预览区域尚未准备好');
    await renderAsync(file, previewBody.value, previewStyles.value, {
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
  } catch {
    if (!disposed && request === previewRequest)
      previewError.value = '该版本暂时无法预览，请稍后重试或联系管理员';
  } finally {
    if (!disposed && request === previewRequest) previewLoading.value = false;
  }
}

watch(
  () => props.bindingId,
  () => {
    items.value = [];
    selectedDetail.value = null;
    comments.value = [];
    void load();
  },
  { immediate: true },
);

watch(detailVisible, (visible) => {
  if (!visible) {
    detailRequest += 1;
    detailLoading.value = false;
  }
});

watch(previewVisible, (visible) => {
  if (!visible) {
    previewRequest += 1;
    previewLoading.value = false;
    clearPreview();
  }
});

onBeforeUnmount(() => {
  disposed = true;
  listController?.abort();
  listRequest += 1;
  detailRequest += 1;
  previewRequest += 1;
  clearPreview();
});
</script>

<template>
  <section class="document-versions" aria-label="在线文档正式版本">
    <div class="document-versions__heading">
      <div>
        <h4>正式入库版本</h4>
        <p>在线编辑保存后自动核验入库。历史版本、正文比较与业务批注均保留在此处。</p>
      </div>
      <div class="document-versions__heading-actions">
        <span v-if="!loading" class="document-versions__count">共 {{ items.length }} 个版本</span>
        <t-button size="small" variant="text" :loading="loading" @click="load">刷新</t-button>
      </div>
    </div>

    <t-alert v-if="error" theme="warning" :message="error" />
    <t-alert v-if="success" theme="success" :message="success" />
    <div v-if="loading" class="document-versions__empty">正在读取文档版本…</div>
    <div v-else-if="!items.length && !error" class="document-versions__empty">
      <strong>暂无正式入库版本</strong>
      <span>打开该附件的在线编辑器并点击保存，CRM 将自动生成正式版本。</span>
    </div>
    <div v-else-if="items.length" class="document-versions__table-wrap">
      <table class="document-versions__table">
        <thead>
          <tr>
            <th>版本</th>
            <th>SHA-256</th>
            <th>大小</th>
            <th>来源</th>
            <th>入库人</th>
            <th>入库时间</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in items" :key="row.id">
            <td>
              <span class="document-versions__version">V{{ row.version }}</span>
              <span v-if="row.current" class="document-versions__current">当前</span>
            </td>
            <td>
              <code :title="row.sha256">{{ row.sha256 }}</code>
            </td>
            <td>{{ formatBytes(row.byteSize) }}</td>
            <td>{{ sourceLabel(row.source) }}</td>
            <td>{{ row.createdByName || '—' }}</td>
            <td>{{ formatDate(row.createdAt) }}</td>
            <td>
              <div class="document-versions__row-actions">
                <t-button size="small" variant="text" @click="openDetail(row)">详情</t-button>
                <t-button size="small" variant="text" @click="preview(row)">预览</t-button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>

  <t-dialog
    :visible="detailVisible"
    :header="selectedDetail ? documentName + ' · V' + selectedDetail.version : '版本详情'"
    width="min(1120px, 96vw)"
    :footer="false"
    :close-on-overlay-click="false"
    @close="detailVisible = false"
  >
    <section class="document-versions__detail">
      <div v-if="detailLoading" class="document-versions__preview-loading">
        <t-loading size="large" />
        <span>正在读取版本正文与业务批注…</span>
      </div>
      <t-alert v-if="detailError" theme="warning" :message="detailError" />
      <template v-if="selectedDetail">
        <div class="document-versions__detail-meta">
          <span>CRM 正式版本 V{{ selectedDetail.version }}</span>
          <code :title="selectedDetail.sha256">SHA-256：{{ selectedDetail.sha256 }}</code>
        </div>
        <div class="document-versions__detail-toolbar">
          <label>
            与版本比较
            <select v-model="compareFrom">
              <option value="">选择基准版本</option>
              <option
                v-for="item in items"
                :key="item.id"
                :value="item.id"
                :disabled="item.id === selectedDetail.id"
              >
                V{{ item.version }}{{ item.current ? '（当前）' : '' }}
              </option>
            </select>
          </label>
          <t-button
            size="small"
            variant="outline"
            :disabled="!compareFrom || compareFrom === selectedDetail.id"
            @click="compare"
            >比较正文</t-button
          >
          <t-button
            v-if="canManage"
            size="small"
            variant="outline"
            theme="warning"
            :loading="actionBusy"
            @click="restore"
            >恢复为新版本</t-button
          >
        </div>
        <pre v-if="changes.length" class="document-versions__diff"><span
          v-for="(line, index) in changes"
          :key="index"
          :class="'document-versions__diff-' + line.type"
        >{{ line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' ' }} {{ line.text }}{{ '\n' }}</span></pre>
        <div ref="detailTextRoot" class="document-versions__text" @mouseup="selectQuote">
          <template v-if="highlight"
            >{{ selectedDetail.text.slice(0, highlight.start)
            }}<mark>{{ selectedDetail.text.slice(highlight.start, highlight.end) }}</mark
            >{{ selectedDetail.text.slice(highlight.end) }}</template
          ><template v-else>{{ selectedDetail.text }}</template>
        </div>
        <div class="document-versions__comments">
          <h5>本版本的 CRM 业务批注</h5>
          <div v-if="!comments.length" class="document-versions__comment-empty">暂无业务批注</div>
          <article v-for="comment in comments" :key="comment.id" class="document-versions__comment">
            <div class="document-versions__comment-heading">
              <strong>{{ comment.createdByName }}</strong>
              <span>{{ formatDate(comment.createdAt) }}</span>
              <span v-if="comment.parentId">回复</span>
            </div>
            <blockquote>{{ comment.quote }}</blockquote>
            <p>{{ comment.body }}</p>
            <div class="document-versions__row-actions">
              <t-button size="small" variant="text" @click="locate(comment)">定位原文</t-button>
              <t-button v-if="canManage" size="small" variant="text" @click="reply(comment)"
                >回复</t-button
              >
            </div>
          </article>
          <div v-if="canManage" class="document-versions__comment-form">
            <p>在上方正文中选中文字，即可添加批注。</p>
            <blockquote>{{ quote || '尚未选择原文' }}</blockquote>
            <t-textarea
              v-model="commentBody"
              maxlength="2000"
              placeholder="填写业务批注"
              :autosize="{ minRows: 3, maxRows: 6 }"
            />
            <t-button
              theme="primary"
              :disabled="actionBusy || !quote || !commentBody.trim()"
              :loading="actionBusy"
              @click="submitComment"
              >{{ parentId ? '保存回复' : '保存批注' }}</t-button
            >
          </div>
        </div>
      </template>
    </section>
  </t-dialog>

  <t-dialog
    :visible="previewVisible"
    :header="previewTitle + ' · V' + previewVersion"
    width="min(1120px, 96vw)"
    :footer="false"
    :close-on-overlay-click="false"
    @close="previewVisible = false"
  >
    <section class="document-versions__preview">
      <div class="document-versions__preview-meta">
        <span>CRM 正式入库版本 · 只读预览</span>
        <span>此处展示已核验并保存的 DOCX 文件</span>
      </div>
      <t-alert v-if="previewError" theme="error" :message="previewError" />
      <div v-if="previewLoading" class="document-versions__preview-loading">
        <t-loading size="large" />
        <span>正在读取正式版本…</span>
      </div>
      <div v-show="!previewLoading && !previewError" class="document-versions__preview-scroll">
        <div ref="previewStyles" class="document-versions__preview-styles"></div>
        <div ref="previewBody" class="document-versions__preview-body"></div>
      </div>
    </section>
  </t-dialog>
</template>

<style scoped>
.document-versions {
  display: grid;
  gap: 12px;
  min-width: 0;
  padding-top: 18px;
  border-top: 1px solid var(--td-border-level-1-color);
}
.document-versions__heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.document-versions__heading h4 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}
.document-versions__heading p {
  margin: 5px 0 0;
  color: var(--td-text-color-secondary);
  font-size: 12px;
}
.document-versions__heading-actions,
.document-versions__row-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.document-versions__count {
  flex: none;
  color: var(--td-text-color-secondary);
  font-size: 12px;
}
.document-versions__empty {
  display: grid;
  gap: 6px;
  padding: 22px 16px;
  border: 1px dashed var(--td-border-level-2-color);
  border-radius: var(--crm-radius-control, 8px);
  color: var(--td-text-color-secondary);
  font-size: 13px;
}
.document-versions__empty strong {
  color: var(--td-text-color-primary);
  font-weight: 500;
}
.document-versions__table-wrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: var(--crm-radius-control, 8px);
}
.document-versions__table {
  width: 100%;
  min-width: 850px;
  border-collapse: collapse;
  font-size: 12px;
  text-align: left;
}
.document-versions__table th,
.document-versions__table td {
  padding: 12px 14px;
  border-bottom: 1px solid var(--td-border-level-1-color);
  white-space: nowrap;
}
.document-versions__table th {
  background: var(--td-bg-color-container-hover, var(--crm-neutral-soft));
  color: var(--td-text-color-secondary);
  font-weight: 500;
}
.document-versions__table tbody tr:last-child td {
  border-bottom: 0;
}
.document-versions__table code,
.document-versions__detail-meta code {
  display: inline-block;
  max-width: 190px;
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: middle;
  color: var(--td-text-color-secondary);
  font-size: 11px;
}
.document-versions__version {
  color: var(--td-text-color-primary);
  font-weight: 600;
}
.document-versions__current {
  margin-left: 6px;
  padding: 2px 6px;
  border-radius: 10px;
  background: var(--crm-brand-soft);
  color: var(--td-brand-color);
  font-size: 11px;
}
.document-versions__detail {
  display: grid;
  gap: 14px;
  min-width: 0;
}
.document-versions__detail-meta,
.document-versions__preview-meta {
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
.document-versions__detail-toolbar {
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: 10px;
}
.document-versions__detail-toolbar label {
  display: grid;
  gap: 5px;
  color: var(--td-text-color-secondary);
  font-size: 12px;
}
.document-versions__detail-toolbar select {
  min-width: 160px;
  padding: 7px 10px;
  border: 1px solid var(--td-border-level-2-color);
  border-radius: var(--crm-radius-control, 8px);
  background: var(--td-bg-color-container);
  color: var(--td-text-color-primary);
}
.document-versions__diff,
.document-versions__text {
  max-height: min(48vh, 560px);
  overflow: auto;
  padding: 16px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 8px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.8;
  color: var(--td-text-color-primary);
  background: var(--td-bg-color-container);
  font-family: inherit;
  font-size: 13px;
}
.document-versions__diff {
  background: var(--crm-neutral-soft);
}
.document-versions__diff-add {
  color: var(--td-success-color);
}
.document-versions__diff-remove {
  color: var(--td-error-color);
}
.document-versions__comments {
  display: grid;
  gap: 10px;
}
.document-versions__comments h5 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}
.document-versions__comment-empty {
  padding: 14px;
  border: 1px dashed var(--td-border-level-2-color);
  border-radius: 8px;
  color: var(--td-text-color-secondary);
  font-size: 12px;
}
.document-versions__comment {
  padding: 12px;
  border-bottom: 1px solid var(--td-border-level-1-color);
}
.document-versions__comment-heading {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  color: var(--td-text-color-secondary);
  font-size: 12px;
}
.document-versions__comment-heading strong {
  color: var(--td-text-color-primary);
}
.document-versions__comment blockquote,
.document-versions__comment-form blockquote {
  margin: 8px 0;
  padding: 8px 12px;
  border-left: 3px solid var(--td-brand-color);
  background: var(--crm-neutral-soft);
  color: var(--td-text-color-secondary);
  font-size: 12px;
}
.document-versions__comment p {
  margin: 6px 0;
  color: var(--td-text-color-primary);
  font-size: 13px;
}
.document-versions__comment-form {
  display: grid;
  gap: 10px;
  padding: 14px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 8px;
}
.document-versions__comment-form p {
  margin: 0;
  color: var(--td-text-color-secondary);
  font-size: 12px;
}
.document-versions__preview {
  display: grid;
  gap: 12px;
}
.document-versions__preview-scroll {
  max-height: min(72vh, 900px);
  min-height: 420px;
  overflow: auto;
  padding: 12px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 8px;
  background: #eef1f5;
}
.document-versions__preview-styles {
  display: contents;
}
.document-versions__preview-body {
  min-width: 0;
}
.document-versions__preview-body :deep(.docx-wrapper) {
  padding: 18px 0;
  background: transparent;
}
.document-versions__preview-body :deep(.docx) {
  margin: 0 auto 16px;
  box-shadow: 0 2px 12px rgb(15 23 42 / 10%);
}
.document-versions__preview-loading {
  min-height: 360px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 12px;
  color: var(--td-text-color-secondary);
}
@media (max-width: 700px) {
  .document-versions__preview-scroll {
    max-height: 68vh;
    min-height: 360px;
    padding: 6px;
  }
  .document-versions__detail-toolbar {
    align-items: stretch;
  }
}
</style>
