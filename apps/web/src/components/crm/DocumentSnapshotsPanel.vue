<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { snapshotsApi, type Snapshot, type BusinessComment } from '@/services/document-snapshots';
const props = defineProps<{ bindingId: string; canManage: boolean }>();
const items = ref<Snapshot[]>([]),
  selected = ref<(Snapshot & { text: string }) | null>(null),
  comments = ref<BusinessComment[]>([]);
const current = ref(0),
  error = ref(''),
  busy = ref(false),
  from = ref('');
const changes = ref<{ type: string; text: string }[]>([]),
  body = ref(''),
  quote = ref(''),
  start = ref(0),
  parentId = ref<string | undefined>();
const contentRoot = ref<HTMLElement | null>(null),
  highlight = ref<{ start: number; end: number } | null>(null);
let live = true;
async function load() {
  try {
    const result = await snapshotsApi.list(props.bindingId);
    if (live) {
      items.value = result.items;
      current.value = result.currentVersion;
    }
  } catch {
    if (live) {
      items.value = [];
      selected.value = null;
      comments.value = [];
      error.value = '正文历史暂不可用，请确认权限及数据库更新状态';
    }
  }
}
async function choose(row: Snapshot) {
  error.value = '';
  changes.value = [];
  highlight.value = null;
  body.value = '';
  quote.value = '';
  parentId.value = undefined;
  try {
    const [detail, list] = await Promise.all([
      snapshotsApi.detail(props.bindingId, row.id),
      snapshotsApi.comments(props.bindingId, row.id),
    ]);
    if (live) {
      selected.value = detail;
      comments.value = list.items;
    }
  } catch {
    if (live) {
      selected.value = null;
      error.value = '正文读取失败，请确认访问权限或联系管理员核对文件完整性';
    }
  }
}
async function compare() {
  if (!selected.value || !from.value) return;
  try {
    const r = await snapshotsApi.diff(props.bindingId, from.value, selected.value.id);
    if (live) changes.value = r.changes;
  } catch {
    if (live) error.value = '版本比较未完成，请重新选择有权查看的正文版本';
  }
}
async function restore() {
  if (!selected.value) return;
  if (!window.confirm('将历史正文恢复为新的 CRM 快照。在线编辑器正文不会改变。是否继续？')) return;
  busy.value = true;
  try {
    await snapshotsApi.restore(props.bindingId, selected.value.id, current.value);
    await load();
  } catch {
    if (live) error.value = '恢复未完成，当前版本或访问权限可能已变化，请刷新后重试';
  } finally {
    if (live) busy.value = false;
  }
}
function selectQuote() {
  const selection = window.getSelection(),
    root = contentRoot.value;
  if (!selection?.rangeCount || !root) return;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return;
  const prefix = range.cloneRange();
  prefix.selectNodeContents(root);
  prefix.setEnd(range.startContainer, range.startOffset);
  quote.value = selection.toString().slice(0, 500);
  start.value = prefix.toString().length;
  parentId.value = undefined;
}
function locate(c: BusinessComment) {
  if (!selected.value || selected.value.text.slice(c.start, c.start + c.quote.length) !== c.quote) {
    error.value = '该批注原文无法定位';
    return;
  }
  highlight.value = { start: c.start, end: c.start + c.quote.length };
  contentRoot.value?.scrollIntoView?.({ block: 'center' });
}
function reply(c: BusinessComment) {
  quote.value = c.quote;
  start.value = c.start;
  parentId.value = c.id;
  body.value = '';
}
async function submit() {
  if (!selected.value || !quote.value || !body.value.trim()) return;
  busy.value = true;
  try {
    await snapshotsApi.comment(props.bindingId, {
      snapshotId: selected.value.id,
      quote: quote.value,
      start: start.value,
      body: body.value.trim(),
      parentId: parentId.value,
    });
    await choose(selected.value);
  } catch {
    if (live) error.value = '批注未保存，请确认原文、业务编辑权限及访问状态';
  } finally {
    if (live) busy.value = false;
  }
}
onMounted(load);
onBeforeUnmount(() => {
  live = false;
});
</script>
<template>
  <div class="snapshot-panel">
    <t-alert
      theme="info"
      message="此处为 CRM 内部快照与业务批注。版本比较仅比较正文文本；恢复不改变在线编辑器，也不代表 JitWord 原生版本或批注同步。"
    />
    <t-alert v-if="error" theme="warning" :message="error" />
    <t-button size="small" @click="load">刷新历史</t-button>
    <p v-if="!items.length">暂无已确认入库的正文版本</p>
    <div class="snapshot-layout">
      <aside>
        <button v-for="row in items" :key="row.id" class="snapshot-version" @click="choose(row)">
          <strong>版本 {{ row.version }}{{ row.current ? ' · 当前' : '' }}</strong>
          <span
            >{{ row.createdByName }} · {{ new Date(row.createdAt).toLocaleString('zh-CN') }}</span
          >
        </button>
      </aside>
      <section v-if="selected">
        <h4>版本 {{ selected.version }} · CRM 快照</h4>
        <p class="snapshot-hash">SHA-256：{{ selected.sha256 }}</p>
        <label
          >对比版本
          <select v-model="from">
            <option value="">请选择</option>
            <option v-for="r in items" :key="r.id" :value="r.id">版本 {{ r.version }}</option>
          </select></label
        >
        <t-button size="small" :disabled="!from" @click="compare">比较正文</t-button>
        <t-button v-if="canManage" size="small" :disabled="busy" @click="restore"
          >恢复 CRM 快照</t-button
        >
        <pre
          v-if="changes.length"
          class="snapshot-diff"
        ><span v-for="(line,index) in changes" :key="index" :class="line.type">{{ line.type==='add'?'+':line.type==='remove'?'-':' ' }} {{ line.text }}{{ '\n' }}</span></pre>
        <div ref="contentRoot" class="snapshot-body" @mouseup="selectQuote">
          <template v-if="highlight"
            >{{ selected.text.slice(0, highlight.start)
            }}<mark>{{ selected.text.slice(highlight.start, highlight.end) }}</mark
            >{{ selected.text.slice(highlight.end) }}</template
          ><template v-else>{{ selected.text }}</template>
        </div>
        <h4>本版本的 CRM 业务批注</h4>
        <article v-for="c in comments" :key="c.id" class="snapshot-comment">
          <strong>{{ c.createdByName }}</strong> · {{ new Date(c.createdAt).toLocaleString('zh-CN')
          }}<span v-if="c.parentId"> · 回复</span>
          <blockquote>{{ c.quote }}</blockquote>
          <p>{{ c.body }}</p>
          <t-button size="small" @click="locate(c)">定位版本原文</t-button
          ><t-button v-if="canManage" size="small" @click="reply(c)">回复</t-button>
        </article>
        <div v-if="canManage">
          <p>选择上方正文中的文字后填写批注。回复与新批注会提醒仍有权访问的相关作者。</p>
          <blockquote>{{ quote || '尚未选择原文' }}</blockquote>
          <textarea
            v-model="body"
            maxlength="2000"
            aria-label="业务批注"
            placeholder="填写业务批注"
          /><t-button :disabled="busy || !quote || !body.trim()" @click="submit">{{
            parentId ? '保存回复' : '保存批注'
          }}</t-button>
        </div>
      </section>
    </div>
  </div>
</template>
<style scoped>
.snapshot-panel {
  display: grid;
  gap: 12px;
}
.snapshot-layout {
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr);
  gap: 16px;
}
.snapshot-version {
  display: grid;
  gap: 6px;
  width: 100%;
  text-align: left;
  padding: 12px;
  background: var(--td-bg-color-container);
  color: var(--td-text-color-primary);
  border: 1px solid var(--td-border-level-2-color);
  cursor: pointer;
}
.snapshot-version span {
  font-size: 12px;
}
.snapshot-body,
.snapshot-diff {
  white-space: pre-wrap;
  overflow: auto;
  max-height: 360px;
  padding: 16px;
  border: 1px solid var(--td-border-level-2-color);
}
.snapshot-hash {
  overflow-wrap: anywhere;
  font-size: 12px;
}
.snapshot-comment {
  padding: 12px;
  border-bottom: 1px solid var(--td-border-level-2-color);
}
.add {
  color: var(--td-success-color);
}
.remove {
  color: var(--td-error-color);
}
textarea {
  width: 100%;
  min-height: 80px;
}
@media (max-width: 700px) {
  .snapshot-layout {
    grid-template-columns: 1fr;
  }
}

.snapshot-version {
  border-radius: var(--crm-radius-control);
  margin-bottom: 8px;
}
.snapshot-version:hover {
  border-color: var(--td-brand-color);
  background: var(--crm-brand-soft);
}
.snapshot-body,
.snapshot-diff {
  border-radius: var(--crm-radius-control);
  line-height: 1.8;
}
textarea {
  padding: 12px;
  border: 1px solid var(--td-border-level-2-color);
  border-radius: var(--crm-radius-control);
  color: var(--td-text-color-primary);
  background: #fff;
  resize: vertical;
}
textarea:focus-visible {
  outline: 2px solid var(--td-brand-color-focus);
  border-color: var(--td-brand-color);
}
pre {
  background: var(--crm-neutral-soft);
  border-color: var(--td-border-level-1-color);
}
</style>
