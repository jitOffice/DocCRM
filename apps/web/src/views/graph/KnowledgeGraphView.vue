<script setup lang="ts">
import { toUserMessage } from '@/utils/user-message';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useAuthStore } from '@/stores/auth';
import GraphCanvas from '@/components/crm/GraphCanvas.vue';
import StatusTag from '@/components/crm/StatusTag.vue';
import { useRoute, useRouter } from 'vue-router';
import { localDocumentsApi } from '@/services/local-documents';
import {
  graphApi,
  GRAPH_TYPE_LABELS,
  GRAPH_EDGE_LABELS,
  type GraphNode,
  type GraphResult,
} from '@/services/graph';
const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const kind = ref('customer');
const query = ref('');
const results = ref<GraphNode[]>([]);
const total = ref(0);
const searchPage = ref(1);
const graph = ref<GraphResult | null>(null);
const selectedNodeKey = ref('');
const selected = computed(
  () => graph.value?.nodes.find((node) => node.key === selectedNodeKey.value) || null,
);
const busy = ref(false);
const error = ref('');
const nodeFilter = ref('');
const relation = ref('');
const nodeSearch = ref('');
const target = ref('');
const zoom = ref(100);
const sourceVisible = ref(false);
const sourceBusy = ref(false);
const sourceError = ref('');
const source = ref<Awaited<ReturnType<typeof localDocumentsApi.chunks>> | null>(null);
async function showDocument(node: GraphNode) {
  sourceVisible.value = true;
  sourceBusy.value = true;
  sourceError.value = '';
  source.value = null;
  try {
    source.value = await localDocumentsApi.chunks(node.id);
  } catch (cause) {
    sourceError.value = toUserMessage(cause, '原文读取失败');
  } finally {
    sourceBusy.value = false;
  }
}
const hidden = ref(new Set<string>());
type SavedGraphSelection = Pick<GraphNode, 'key' | 'kind' | 'id'>;

function graphSelectionStorageKey(): string | null {
  const userId = auth.user?.id;
  return userId ? `doccrm:business-graph:selected:${userId}` : null;
}

function readSavedSelection(): SavedGraphSelection | null {
  const key = graphSelectionStorageKey();
  if (!key || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<SavedGraphSelection>;
    if (typeof value.kind !== 'string' || typeof value.id !== 'string') return null;
    return {
      kind: value.kind,
      id: value.id,
      key: typeof value.key === 'string' ? value.key : `${value.kind}:${value.id}`,
    };
  } catch {
    return null;
  }
}

function saveSelection(node: GraphNode): void {
  const key = graphSelectionStorageKey();
  if (!key || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      key,
      JSON.stringify({ key: node.key, kind: node.kind, id: node.id }),
    );
  } catch {
    // Selection persistence is optional; graph interaction remains available.
  }
}

function setSelectedNode(node: GraphNode | null): void {
  selectedNodeKey.value = node?.key || '';
  if (node) saveSelection(node);
  else {
    const key = graphSelectionStorageKey();
    if (key && typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(key);
      } catch {
        // Ignore storage restrictions.
      }
    }
  }
}

let generation = 0;
let disposed = false;
const kindOptions = [
  'customer',
  'contact',
  'lead',
  'opportunity',
  'quote',
  'contract',
  'delivery',
  'ticket',
  'success',
  'payment',
  'task',
  'activity',
  'document',
].map((value) => ({ value, label: GRAPH_TYPE_LABELS[value] }));
const typeOptions = Object.entries(GRAPH_TYPE_LABELS).map(([value, label]) => ({ value, label }));
const relationOptions = Object.entries(GRAPH_EDGE_LABELS).map(([value, label]) => ({
  value,
  label,
}));
const nodes = computed(
  () =>
    graph.value?.nodes.filter(
      (node) =>
        (!hidden.value.has(node.key) || node.key === selectedNodeKey.value) &&
        (!simplified.value ||
          !['user', 'department', 'activity'].includes(node.kind) ||
          graph.value?.path.includes(node.key) ||
          node.key === graph.value?.root ||
          node.key === selectedNodeKey.value) &&
        (!nodeFilter.value ||
          node.kind === nodeFilter.value ||
          node.key === graph.value?.root ||
          node.key === selectedNodeKey.value),
    ) || [],
);
const edges = computed(() => {
  const keys = new Set(nodes.value.map((node) => node.key));
  return (
    graph.value?.edges.filter(
      (edge) =>
        keys.has(edge.source) &&
        keys.has(edge.target) &&
        (!relation.value || relation.value === edge.type),
    ) || []
  );
});
const simplified = ref(false);
const graphCanvas = ref<InstanceType<typeof GraphCanvas>>();
watch(
  () => graph.value?.nodes.length,
  (count) => {
    if (count && count > 60) simplified.value = true;
  },
);
const relatedEdges = computed(
  () =>
    graph.value?.edges.filter(
      (e) => e.source === selected.value?.key || e.target === selected.value?.key,
    ) || [],
);
const relatedNodes = computed(() => {
  const keys = new Set(relatedEdges.value.flatMap((e) => [e.source, e.target]));
  return graph.value?.nodes.filter((n) => keys.has(n.key) && n.key !== selected.value?.key) || [];
});
async function search() {
  const request = ++generation;
  busy.value = true;
  error.value = '';
  try {
    const response = await graphApi.search(kind.value, query.value, searchPage.value);
    if (request !== generation || disposed) return;
    results.value = response.items;
    total.value = response.total;
    if (!response.items.length) {
      graph.value = null;
      hidden.value = new Set();
      target.value = '';
      setSelectedNode(null);
    }
  } catch (cause) {
    if (request === generation) error.value = toUserMessage(cause, '节点搜索失败');
  } finally {
    if (request === generation) busy.value = false;
  }
}
async function open(node: GraphNode, quiet = false): Promise<boolean> {
  const request = ++generation;
  busy.value = true;
  if (!quiet) error.value = '';
  try {
    const result = await graphApi.query(node.kind, node.id, 1);
    if (request !== generation || disposed) return false;
    const root =
      result.nodes.find((item) => item.key === result.root) ||
      result.nodes.find((item) => item.key === node.key);
    if (!root) {
      if (!quiet) error.value = '当前节点暂无可访问的关系信息';
      return false;
    }
    graph.value = result;
    error.value = '';
    setSelectedNode(root);
    hidden.value = new Set();
    target.value = '';
    return true;
  } catch (cause) {
    if (request === generation && !quiet)
      error.value = toUserMessage(cause, '关系图谱加载失败');
    return false;
  } finally {
    if (request === generation) busy.value = false;
  }
}
function selectNode(node: GraphNode): void {
  if (!graph.value?.nodes.some((item) => item.key === node.key)) return;
  setSelectedNode(node);
}
async function expand(node = selected.value) {
  if (!node || !graph.value) return;
  const request = ++generation;
  busy.value = true;
  error.value = '';
  try {
    const result = await graphApi.query(node.kind, node.id, 1);
    if (request !== generation || disposed || !graph.value) return;
    const map = new Map([...graph.value.nodes, ...result.nodes].map((item) => [item.key, item]));
    if (map.size > 150) throw new Error('当前画布已达到 150 个节点，请以所选节点为中心重新查看');
    const links = new Map(
      [...graph.value.edges, ...result.edges].map((edge) => [
        edge.source + '|' + edge.target + '|' + edge.type,
        edge,
      ]),
    );
    graph.value = {
      ...graph.value,
      nodes: [...map.values()],
      edges: [...links.values()],
      truncated: result.truncated,
      elapsedMs: result.elapsedMs,
    };
    hidden.value = new Set();
  } catch (cause) {
    error.value = toUserMessage(cause, '关系展开失败');
  } finally {
    busy.value = false;
  }
}
function collapse() {
  if (!selected.value || !graph.value) return;
  const neighbors = graph.value.edges
    .flatMap((edge) =>
      edge.source === selected.value!.key
        ? [edge.target]
        : edge.target === selected.value!.key
          ? [edge.source]
          : [],
    )
    .filter((key) => key !== graph.value!.root);
  hidden.value = new Set([...hidden.value, ...neighbors]);
}
async function findPath() {
  if (!graph.value || !target.value) return;
  const root = graph.value.nodes.find((node) => node.key === graph.value!.root);
  if (!root) return;
  busy.value = true;
  error.value = '';
  try {
    const result = await graphApi.query(root.kind, root.id, 3, target.value);
    graph.value = result;
    const nextSelection =
      result.nodes.find((node) => node.key === selectedNodeKey.value) ||
      result.nodes.find((node) => node.key === result.root) ||
      null;
    setSelectedNode(nextSelection);
    hidden.value = new Set();
    if (!result.path.length) error.value = '在当前可访问的三层关系范围内未找到路径';
  } catch (cause) {
    error.value = toUserMessage(cause, '路径查询失败');
  } finally {
    busy.value = false;
  }
}
function goDetail(node: GraphNode) {
  const paths: Record<string, string> = {
    customer: '/crm/customers',
    contact: '/crm/contacts',
    lead: '/crm/leads',
    opportunity: '/crm/opportunities',
    task: '/crm/tasks',
    activity: '/crm/activities',
    quote: '/finance/quotes',
    contract: '/finance/contracts',
    delivery: '/delivery',
    ticket: '/service/tickets',
    success: '/customer-success',
    payment: '/finance/payments',
    receipt: '/finance/payments',
    document: '/documents',
    binding: '/documents',
    user: '/admin/users',
    department: '/admin/departments',
  };
  void router.push({
    path: paths[node.detailKind || node.kind] || '/workspace',
    query: { recordId: node.detailId || node.id },
  });
}
onMounted(async () => {
  await search();
  if (disposed) return;

  if (typeof route.query.kind === 'string' && typeof route.query.recordId === 'string') {
    const opened = await open({
      key: route.query.kind + ':' + route.query.recordId,
      kind: route.query.kind,
      id: route.query.recordId,
      label: '',
      typeLabel: '',
      status: null,
    });
    if (opened) return;
  }

  const saved = readSavedSelection();
  if (saved) {
    const restored = await open(
      {
        ...saved,
        label: '',
        typeLabel: '',
        status: null,
      },
      true,
    );
    if (restored) return;
    setSelectedNode(null);
  }

  const firstNode = results.value[0];
  if (firstNode) await open(firstNode);
});
onBeforeUnmount(() => {
  disposed = true;
  generation++;
});
</script>
<template>
  <div class="doccrm-page">
    <AppPageHeader
      title="业务关系图谱"
      description="从真实业务记录展开客户、商机、合同和文档关系；所有可见节点都经过当前权限校验。"
    />
    <t-alert v-if="error" theme="warning" :message="error" />
    <div class="graph-layout">
      <t-card :bordered="false" title="查找业务节点" class="graph-search-panel"
        ><div class="graph-search">
          <t-select v-model="kind" :options="kindOptions" /><t-input
            v-model="query"
            clearable
            placeholder="输入名称"
            @enter="
              searchPage = 1;
              search();
            "
          /><t-button
            :loading="busy"
            @click="
              searchPage = 1;
              search();
            "
            >查询节点</t-button
          >
        </div>
        <div class="graph-overview-stats">
          <div>
            <strong>{{ graph?.nodes.length || 0 }}</strong><small>当前节点</small>
          </div>
          <div>
            <strong>{{ graph?.edges.length || 0 }}</strong><small>业务关系</small>
          </div>
        </div>
        <div class="graph-search-results">
          <button
            v-for="node in results"
            :key="node.key"
            :class="{ 'is-selected': node.key === selectedNodeKey }"
            :aria-pressed="node.key === selectedNodeKey"
            @click="open(node)"
          >
            <strong>{{ node.label }}</strong><small>{{ node.typeLabel }}</small>
          </button>
          <p v-if="!results.length" class="graph-secondary">暂无可访问的业务节点</p>
        </div>
        <t-pagination
          v-if="total > 20"
          class="graph-search-pagination"
          v-model="searchPage"
          :total="total"
          :page-size="20"
          size="small"
          :show-page-size="false"
          :total-content="false"
          @current-change="search"
        />
      </t-card>
      <t-card :bordered="false" class="graph-stage"
        ><div class="graph-stage-heading">
          <div class="graph-stage-title">
            <strong>业务关系全景</strong>
            <span>节点按真实业务关系自动排布；点击查看详情，双击展开下级关系</span>
          </div>
          <div class="graph-stage-counts">
            <span
              ><strong>{{ nodes.length }}</strong> 个节点</span
            >
            <span
              ><strong>{{ edges.length }}</strong> 条关系</span
            >
          </div>
        </div>
        <div class="graph-controls">
          <t-input v-model="nodeSearch" clearable placeholder="定位画布中的节点" /><t-select
            v-model="nodeFilter"
            :options="typeOptions"
            clearable
            placeholder="全部节点类型"
          /><t-select
            v-model="relation"
            :options="relationOptions"
            clearable
            placeholder="全部关系类型"
          /><t-select
            v-model="target"
            :options="
              (graph?.nodes || [])
                .filter((node) => node.key !== graph?.root)
                .map((node) => ({ value: node.key, label: node.label }))
            "
            clearable
            placeholder="路径目标"
          /><t-button variant="outline" :disabled="!target || busy" @click="findPath"
            >查询关系路径</t-button
          >
        </div>
        <t-alert
          v-if="graph?.truncated"
          theme="info"
          message="关系数量较多，当前已限制返回范围。可选择节点继续展开。"
        />
        <div class="graph-view-options">
          <t-checkbox v-model="simplified">精简视图</t-checkbox>
          <t-button size="small" variant="outline" :disabled="!graph" @click="graphCanvas?.fit()"
            >适应画布</t-button
          >
          <div class="graph-zoom graph-zoom--toolbar" aria-label="图谱缩放控制">
            <span>缩放</span>
            <t-button
              size="small"
              variant="outline"
              :disabled="zoom <= 22"
              title="缩小图谱"
              @click="zoom = Math.max(22, zoom - 10)"
              >−</t-button
            >
            <t-slider v-model="zoom" :min="22" :max="240" :step="2" />
            <strong>{{ zoom }}%</strong>
            <t-button
              size="small"
              variant="outline"
              :disabled="zoom >= 240"
              title="放大图谱"
              @click="zoom = Math.min(240, zoom + 10)"
              >+</t-button
            >
          </div>
          <span>拖动节点调整布局 · 滚轮缩放 · 双击展开</span>
        </div>
        <t-loading :loading="busy" show-overlay style="width: 100%"
          ><GraphCanvas
            v-if="graph"
            ref="graphCanvas"
            :nodes="nodes"
            :edges="edges"
            :path="graph.path"
            :root="graph.root"
            :selected="selected?.key || ''"
            :search="nodeSearch"
            :zoom="zoom"
            @select="selectNode($event)"
            @expand="expand($event)"
            @zoom="zoom = $event"
          />
          <div v-else class="graph-empty">选择一个业务节点查看真实关系</div></t-loading
        >
        <div class="graph-legend" aria-label="图谱图例">
          <div class="graph-legend__group">
            <span><i class="graph-shape graph-shape--square"></i>客户</span>
            <span><i class="graph-shape graph-shape--circle"></i>联系人</span>
            <span><i class="graph-shape graph-shape--hexagon"></i>线索 / 商机</span>
            <span><i class="graph-shape graph-shape--diamond"></i>合同 / 财务</span>
            <span><i class="graph-shape graph-shape--green"></i>交付 / 服务</span>
            <span><i class="graph-shape graph-shape--cyan"></i>文档</span>
            <span><i class="graph-shape graph-shape--muted"></i>任务 / 人员 / 组织</span>
          </div>
          <div class="graph-legend__group graph-legend__group--edges">
            <span><i class="graph-line graph-line--business"></i>业务关联</span>
            <span><i class="graph-line graph-line--org"></i>组织归属</span>
            <span><i class="graph-line graph-line--convert"></i>线索转化</span>
            <span><i class="graph-line graph-line--finance"></i>财务关系</span>
            <span><i class="graph-line graph-line--document"></i>文档关联</span>
            <span><i class="graph-line graph-line--path"></i>查询路径</span>
          </div>
        </div>
        <div class="graph-footer">
          <span class="graph-secondary"
            >{{ nodes.length }} 个节点 · {{ edges.length }} 条关系{{
              graph ? ' · 查询 ' + graph.elapsedMs + ' 毫秒' : ''
            }}；投影可能存在同步延迟</span
          >
          <span class="graph-footer-zoom">{{ zoom }}% 缩放</span>
        </div>
      </t-card>
      <t-card :bordered="false" class="graph-detail-panel" title="节点详情">
        <template v-if="selected">
          <div class="graph-detail-head">
            <div class="graph-detail-heading">
              <h3>{{ selected.label }}</h3>
              <p class="graph-secondary">{{ selected.typeLabel }}</p>
            </div>
            <StatusTag v-if="selected.status" :status="selected.status" />
          </div>
          <div class="graph-detail-actions">
            <t-button size="small" variant="outline" :loading="busy" @click="expand()"
              >展开周边关系</t-button
            >
            <t-button size="small" variant="outline" @click="collapse">收起周边节点</t-button>
            <t-button size="small" variant="text" @click="open(selected)">以此节点为中心</t-button>
            <t-button
              v-if="selected.kind === 'document'"
              size="small"
              variant="text"
              @click="showDocument(selected)"
              >查看文档原文</t-button
            >
            <t-button
              v-else-if="!['user', 'department'].includes(selected.kind)"
              size="small"
              variant="text"
              @click="goDetail(selected)"
              >进入业务详情</t-button
            >
          </div>
          <div class="graph-detail-summary">
            <strong>{{ relatedEdges.length }}</strong>
            <span>条可见关系</span>
          </div>
          <h4>关联业务与文档</h4>
          <div class="graph-detail-links">
            <button
              v-for="node in relatedNodes"
              :key="node.key"
              type="button"
              @click="selectNode(node)"
            >
              <span>{{ node.typeLabel }}</span>
              <strong>{{ node.label }}</strong>
              <span class="graph-detail-arrow">›</span>
            </button>
          </div>
          <p v-if="!relatedNodes.length" class="graph-secondary">当前范围没有关联记录</p>
        </template>
        <div v-else class="graph-detail-empty">
          <span class="graph-detail-empty-icon">◎</span>
          <strong>选择一个图谱节点</strong>
          <p class="graph-secondary">查看业务信息、关联记录和可用操作。</p>
        </div>
      </t-card>
    </div>
    <t-drawer
      v-model:visible="sourceVisible"
      attach="body"
      :close-btn="true"
      :footer="false"
      :header="source?.document.name || '文档原文'"
      size="min(760px,100vw)"
      ><t-loading :loading="sourceBusy" style="width: 100%"
        ><t-alert v-if="sourceError" theme="error" :message="sourceError" />
        <article v-for="chunk in source?.items || []" :key="chunk.id">
          <strong>{{ chunk.locator }}</strong>
          <p style="white-space: pre-wrap; line-height: 1.8; overflow-wrap: anywhere">
            {{ chunk.text }}
          </p>
        </article></t-loading
      ></t-drawer
    >
  </div>
</template>
<style scoped>
.graph-layout {
  display: grid;
  grid-template-columns: 240px minmax(0, 1fr);
  gap: var(--crm-section-gap);
  align-items: start;
}
.graph-search {
  display: grid;
  gap: 10px;
}
.graph-search-results {
  display: grid;
  gap: 8px;
  margin-top: 16px;
  max-height: 560px;
  overflow-y: auto;
}
.graph-search-results button {
  text-align: left;
  background: var(--td-bg-color-container);
  border: 1px solid var(--td-border-level-1-color);
  border-radius: var(--td-radius-default);
  padding: 12px;
  cursor: pointer;
  color: var(--td-text-color-primary);
}
.graph-search-results strong {
  display: block;
  overflow-wrap: anywhere;
}
.graph-search-results small,
.graph-secondary {
  font-size: var(--crm-font-caption);
  color: var(--td-text-color-secondary);
  line-height: 1.7;
}
.graph-stage {
  min-width: 0;
}
.graph-stage-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 14px;
  flex-wrap: wrap;
}
.graph-stage-title {
  display: grid;
  gap: 4px;
}
.graph-stage-title strong {
  color: var(--td-text-color-primary);
  font-size: 15px;
  font-weight: 650;
}
.graph-stage-title span {
  color: var(--td-text-color-secondary);
  font-size: var(--crm-font-caption);
}
.graph-mode-switch {
  display: inline-flex;
  gap: 4px;
  padding: 4px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 10px;
  background: var(--td-bg-color-container-hover);
}
.graph-mode-switch button {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 34px;
  padding: 0 12px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--td-text-color-secondary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition:
    color 0.18s ease,
    background 0.18s ease,
    box-shadow 0.18s ease;
}
.graph-mode-switch button.active {
  color: var(--td-brand-color);
  background: var(--td-bg-color-container);
  box-shadow: 0 1px 4px rgba(30, 64, 110, 0.12);
  font-weight: 600;
}
.graph-mode-icon {
  font-size: 15px;
  line-height: 1;
}
.graph-legend {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px 16px;
  padding: 10px 12px;
  margin-bottom: 14px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 9px;
  background: var(--crm-neutral-soft);
}
.graph-legend > span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--td-text-color-secondary);
  font-size: 11px;
  white-space: nowrap;
}
.graph-legend i {
  width: 8px;
  height: 8px;
  flex: 0 0 8px;
  border-radius: 50%;
  box-shadow: 0 0 0 3px rgba(100, 116, 139, 0.08);
}
.graph-edge-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  margin: -5px 0 14px;
  padding: 0 4px;
}
.graph-edge-legend > span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--td-text-color-placeholder);
  font-size: 10px;
  white-space: nowrap;
}
.graph-edge-legend i {
  width: 18px;
  height: 0;
  border-top: 2px solid;
  opacity: 0.95;
}
.graph-edge-legend i.is-path {
  border-top-width: 3px;
}
.graph-controls {
  display: grid;
  grid-template-columns: repeat(2, minmax(120px, 1fr));
  gap: 10px;
  margin-bottom: 16px;
}
.graph-empty {
  min-height: 420px;
  display: grid;
  place-items: center;
  color: var(--td-text-color-placeholder);
}
.graph-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  margin-top: 12px;
  flex-wrap: wrap;
}
.graph-zoom {
  width: 180px;
  display: flex;
  align-items: center;
  gap: 12px;
}
.graph-zoom .t-slider {
  flex: 1;
}
@media (max-width: 900px) {
  .graph-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .graph-search {
    grid-template-columns: 1fr 1fr;
  }
  .graph-search-results {
    display: flex;
    overflow: auto;
  }
  .graph-search-results button {
    flex: 0 0 180px;
  }
}
@media (max-width: 550px) {
  .graph-controls {
    grid-template-columns: minmax(0, 1fr);
  }
  .graph-search {
    grid-template-columns: minmax(0, 1fr);
  }
}
.graph-detail {
  min-width: 0;
  overflow-wrap: anywhere;
}
.graph-detail-links {
  display: grid;
  gap: 12px;
}
.graph-view-options {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  margin: 12px 0;
}
.graph-view-options > span {
  color: var(--td-text-color-placeholder);
  font-size: var(--crm-font-caption);
}
@media (max-width: 1400px) and (min-width: 901px) {
  .graph-layout {
    grid-template-columns: 200px minmax(0, 1fr);
  }
  .graph-detail {
    grid-column: 1 / -1;
  }
}
.graph-search > *,
.graph-controls > * {
  min-width: 0;
  max-width: 100%;
  width: 100%;
}
.graph-zoom > span {
  flex-shrink: 0;
  white-space: nowrap;
}

.graph-search-results button:hover {
  border-color: var(--td-brand-color);
  background: var(--crm-brand-soft);
}

.graph-search-results button.is-selected,
.graph-search-results button.is-selected:hover {
  border-color: var(--td-brand-color);
  background: var(--crm-brand-soft);
  color: var(--td-brand-color);
  box-shadow: inset 0 0 0 1px var(--td-brand-color);
}

.graph-search-results button:focus-visible {
  outline: 2px solid var(--td-brand-color);
  outline-offset: 2px;
}
.graph-view-options {
  padding: 12px;
  background: var(--crm-neutral-soft);
  border-radius: var(--crm-radius-control);
}
/* 参考 JitArchives：左侧检索概览 / 中央关系画布 / 右侧节点详情 */
.graph-layout {
  grid-template-columns: 220px minmax(0, 1fr) 270px;
  align-items: stretch;
}
.graph-stage,
.graph-detail-panel {
  min-width: 0;
}
.graph-overview-stats {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin-top: 14px;
}
.graph-overview-stats > div {
  display: grid;
  gap: 3px;
  padding: 10px 12px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 9px;
  background: var(--crm-neutral-soft);
}
.graph-overview-stats strong {
  color: var(--td-brand-color);
  font-size: 20px;
  line-height: 1.2;
  font-weight: 650;
}
.graph-overview-stats small {
  color: var(--td-text-color-secondary);
  font-size: 11px;
}
.graph-stage-counts {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.graph-stage-counts span {
  padding: 5px 9px;
  border-radius: 7px;
  background: var(--crm-neutral-soft);
  color: var(--td-text-color-secondary);
  font-size: 11px;
  white-space: nowrap;
}
.graph-stage-counts strong {
  color: var(--td-text-color-primary);
  font-size: 13px;
  font-weight: 650;
}
.graph-stage .graph-view-options {
  margin: 10px 0 12px;
  padding: 9px 12px;
}
.graph-legend {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 9px;
  background: var(--td-bg-color-container);
}
.graph-legend__group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
}
.graph-legend__group > span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--td-text-color-secondary);
  font-size: 10px;
  white-space: nowrap;
}
.graph-shape {
  display: inline-block;
  width: 12px;
  height: 12px;
  flex: 0 0 12px;
  border: 1px solid transparent;
  background: linear-gradient(135deg, #35a7ff, #0755e9);
}
.graph-shape--square {
  border-radius: 3px;
}
.graph-shape--circle {
  border-radius: 50%;
  background: linear-gradient(135deg, #25d2bc, #008f7d);
}
.graph-shape--hexagon {
  clip-path: polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%);
  background: linear-gradient(135deg, #bd8bff, #6d32d9);
}
.graph-shape--diamond {
  width: 10px;
  height: 10px;
  flex-basis: 10px;
  margin: 0 1px;
  transform: rotate(45deg);
  background: linear-gradient(135deg, #ffc15b, #e56a00);
}
.graph-shape--green {
  border-radius: 50%;
  background: linear-gradient(135deg, #49d4b3, #0d9488);
}
.graph-shape--cyan {
  clip-path: polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%);
  background: linear-gradient(135deg, #7bd8e0, #168c9a);
}
.graph-shape--muted {
  border-radius: 50%;
  background: linear-gradient(135deg, #aebbcb, #64748b);
}
.graph-legend__group--edges {
  padding-top: 7px;
  border-top: 1px solid var(--td-border-level-1-color);
}
.graph-line {
  display: inline-block;
  width: 20px;
  height: 0;
  border-top: 2px solid #6e91bd;
}
.graph-line--org {
  border-top: 2px dotted #9aa8b8;
}
.graph-line--convert {
  border-top: 2px dashed #8a75c9;
}
.graph-line--finance {
  border-top-color: #d99025;
}
.graph-line--document {
  border-top: 2px dashed #159a91;
}
.graph-line--path {
  border-top: 3px solid #1769e0;
}
.graph-detail-panel {
  align-self: start;
}
.graph-detail-panel :deep(.t-card__body) {
  max-height: calc(100vh - 235px);
  overflow-y: auto;
  overscroll-behavior: contain;
}
.graph-detail-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}
.graph-detail-heading {
  min-width: 0;
}
.graph-detail-heading h3 {
  margin: 0 0 4px;
  color: var(--td-text-color-primary);
  font-size: 15px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.graph-detail-heading p {
  margin: 0;
}
.graph-detail-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--td-border-level-1-color);
}
.graph-detail-summary {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin: 12px 0;
  padding: 9px 11px;
  border-radius: 8px;
  background: var(--crm-neutral-soft);
  color: var(--td-text-color-secondary);
  font-size: 12px;
}
.graph-detail-summary strong {
  color: var(--td-brand-color);
  font-size: 19px;
}
.graph-detail-panel h4 {
  margin: 14px 0 8px;
  color: var(--td-text-color-primary);
  font-size: 13px;
  font-weight: 650;
}
.graph-detail-links {
  display: grid;
  gap: 7px;
}
.graph-detail-links button {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 7px;
  width: 100%;
  padding: 9px 10px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 8px;
  background: var(--td-bg-color-container);
  color: var(--td-text-color-primary);
  text-align: left;
  cursor: pointer;
}
.graph-detail-links button:hover {
  border-color: var(--td-brand-color);
  background: var(--crm-brand-soft);
}
.graph-detail-links button > span:first-child {
  color: var(--td-text-color-secondary);
  font-size: 10px;
  white-space: nowrap;
}
.graph-detail-links button strong {
  min-width: 0;
  font-size: 12px;
  font-weight: 550;
  overflow-wrap: anywhere;
}
.graph-detail-arrow {
  color: var(--td-text-color-placeholder);
  font-size: 17px;
}
.graph-detail-empty {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 42px 12px;
  text-align: center;
}
.graph-detail-empty-icon {
  color: var(--td-brand-color);
  font-size: 34px;
}
.graph-detail-empty > strong {
  color: var(--td-text-color-primary);
  font-size: 13px;
}
@media (max-width: 1400px) and (min-width: 1051px) {
  .graph-layout {
    grid-template-columns: 200px minmax(0, 1fr) 250px;
  }
}
@media (max-width: 1050px) and (min-width: 901px) {
  .graph-layout {
    grid-template-columns: 210px minmax(0, 1fr);
  }
  .graph-detail-panel {
    grid-column: 1 / -1;
  }
  .graph-detail-panel :deep(.t-card__body) {
    max-height: 360px;
  }
}
@media (max-width: 900px) {
  .graph-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .graph-detail-panel {
    grid-column: auto;
  }
  .graph-detail-panel :deep(.t-card__body) {
    max-height: none;
  }
  .graph-search-results {
    display: flex;
    overflow-x: auto;
  }
  .graph-search-results button {
    flex: 0 0 180px;
  }
}

/* 左侧节点列表随中间画布等高，结果区滚动，分页固定在卡片底部 */
.graph-search-panel {
  display: flex;
  flex-direction: column;
  align-self: stretch;
  min-height: 0;
}

.graph-search-panel :deep(.t-card__header) {
  flex: 0 0 auto;
}

.graph-search-panel :deep(.t-card__body) {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
}

.graph-search {
  flex: 0 0 auto;
}

.graph-overview-stats {
  flex: 0 0 auto;
}

.graph-search-results {
  flex: 1 1 auto;
  min-height: 180px;
  max-height: none;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
}

.graph-search-pagination {
  flex: 0 0 auto;
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px solid var(--td-border-level-1-color);
}

@media (max-width: 900px) {
  .graph-search-panel {
    min-height: auto;
  }

  .graph-search-panel :deep(.t-card__body) {
    display: block;
  }

  .graph-search-results {
    min-height: 0;
    max-height: 260px;
  }

  .graph-search-pagination {
    margin-top: 12px;
  }
}

/* 两侧信息面板统一高度，列表与详情分别在卡片内部滚动 */
.graph-layout {
  align-items: start;
}

.graph-search-panel,
.graph-detail-panel {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-self: start;
  height: min(680px, calc(100vh - 220px));
  min-height: 480px;
  overflow: hidden;
}

.graph-search-panel :deep(.t-card__header),
.graph-detail-panel :deep(.t-card__header) {
  flex: 0 0 auto;
}

/* t-card 会把 .t-card__body 包进 .t-loading__parent，这层包裹必须一起参与 flex 约束，否则内部滚动失效 */
.graph-search-panel :deep(.t-loading__parent),
.graph-detail-panel :deep(.t-loading__parent) {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.graph-search-panel :deep(.t-card__body),
.graph-detail-panel :deep(.t-card__body) {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  max-height: none;
}

.graph-search-panel :deep(.t-card__body) {
  overflow: hidden;
}

.graph-detail-panel :deep(.t-card__body) {
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
}

/* 详情内容保持自身高度，超出部分交给卡片体滚动，避免被 flex 压缩 */
.graph-detail-panel :deep(.t-card__body) > * {
  flex: 0 0 auto;
}

.graph-search-results {
  flex: 1 1 auto;
  min-height: 0;
  max-height: none;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
  /* 列表容器可以占据剩余空间，但网格行按内容高度排列，不拉伸节点卡片 */
  align-content: start;
  grid-auto-rows: max-content;
}

.graph-search-results button {
  align-self: start;
  height: auto;
}

.graph-search-pagination {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: nowrap;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 100%;
  min-width: 0;
  margin-top: auto;
  overflow: hidden;
  white-space: nowrap;
}

/* 左侧面板宽度有限，分页只保留操作控件，不展示总数占位 */
.graph-search-pagination :deep(.t-pagination__total) {
  display: none;
}

.graph-search-pagination :deep(.t-pagination__btn-prev),
.graph-search-pagination :deep(.t-pagination__btn-next) {
  flex: 0 0 22px;
  width: 22px;
  margin: 0;
}

.graph-search-pagination :deep(.t-pagination__pager) {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  min-width: 0;
}

.graph-search-pagination :deep(.t-pagination__pager li:not(:last-child)) {
  margin-right: 4px;
}

.graph-search-pagination :deep(.t-pagination__number) {
  min-width: 22px;
}

.graph-view-options {
  justify-content: flex-start;
}

.graph-zoom--toolbar {
  width: auto;
  flex: 0 1 330px;
  gap: 8px;
  margin-left: auto;
}

.graph-zoom--toolbar .t-slider {
  flex: 1 1 130px;
  min-width: 90px;
}

.graph-zoom--toolbar strong {
  min-width: 46px;
  color: var(--td-text-color-primary);
  font-size: 12px;
  font-weight: 650;
  text-align: center;
  white-space: nowrap;
}

.graph-footer-zoom {
  color: var(--td-text-color-placeholder);
  font-size: 11px;
  white-space: nowrap;
}

/* 未选择节点时使用紧凑空状态，避免画布区域出现无意义的大块留白 */
.graph-empty {
  min-height: 340px;
}

@media (max-width: 900px) {
  .graph-search-panel,
  .graph-detail-panel {
    height: auto;
    min-height: 0;
    overflow: visible;
  }

  .graph-search-panel :deep(.t-card__body),
  .graph-detail-panel :deep(.t-card__body) {
    display: block;
    overflow: visible;
  }

  .graph-search-panel :deep(.t-loading__parent),
  .graph-detail-panel :deep(.t-loading__parent) {
    display: block;
    overflow: visible;
  }

  .graph-search-results {
    min-height: 0;
    max-height: 260px;
    overflow-y: auto;
  }

  .graph-zoom--toolbar {
    flex: 1 1 100%;
    margin-left: 0;
  }
}
</style>
