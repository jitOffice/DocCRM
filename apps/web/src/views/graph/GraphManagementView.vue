<script setup lang="ts">
import { toUserMessage } from '@/utils/user-message';
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { DialogPlugin, MessagePlugin } from 'tdesign-vue-next';
import { graphApi, GRAPH_TYPE_LABELS, type GraphStatus } from '@/services/graph';
const rebuildLabels: Record<string, string> = {
  PENDING: '等待重建',
  RUNNING: '正在重建',
  DONE: '已完成',
  FAILED: '重建失败',
};
const state = ref<GraphStatus | null>(null);
const consistency = ref<Awaited<ReturnType<typeof graphApi.consistency>> | null>(null);
const busy = ref(false);
const error = ref('');
let timer: ReturnType<typeof setTimeout> | undefined;
let disposed = false;
async function load() {
  busy.value = true;
  error.value = '';
  try {
    const result = await graphApi.status();
    if (disposed) return;
    state.value = result;
    if (
      result.rebuilds.some((row) => ['PENDING', 'RUNNING'].includes(row.status)) ||
      result.counts.some((row) => row.status === 'PENDING' && Number(row.count) > 0)
    )
      timer = setTimeout(() => void load(), 3000);
  } catch (cause) {
    error.value = toUserMessage(cause, '同步状态加载失败');
  } finally {
    busy.value = false;
  }
}
function rebuild() {
  const dialog = DialogPlugin.confirm({
    header: '重建业务关系投影',
    body: '将分批从 MySQL 事实数据恢复关系投影，并清理已不存在的业务节点。业务数据库中的记录不会被重建或清空。',
    confirmBtn: '开始重建',
    cancelBtn: '取消',
    onCancel: () => dialog.destroy(),
    onConfirm: async () => {
      try {
        await graphApi.rebuild();
        dialog.destroy();
        MessagePlugin.success('重建任务已创建');
        await load();
      } catch {
        /* HTTP feedback */
      }
    },
  });
}
async function retry(id: string) {
  try {
    await graphApi.retry(id);
    await load();
  } catch {
    /* HTTP feedback */
  }
}
async function check() {
  busy.value = true;
  try {
    consistency.value = await graphApi.consistency();
  } catch (cause) {
    error.value = toUserMessage(cause, '一致性检查失败');
  } finally {
    busy.value = false;
  }
}
async function retryRebuild(id: string) {
  try {
    await graphApi.retryRebuild(id);
    await load();
  } catch {
    /* Shared feedback */
  }
}
onMounted(() => void load());
onBeforeUnmount(() => {
  disposed = true;
  clearTimeout(timer);
});
</script>
<template>
  <div class="doccrm-page">
    <AppPageHeader
      title="图谱同步管理"
      description="监控 MySQL 到 FalkorDB 的事务事件、失败重试和投影重建。"
      ><template #actions
        ><t-space
          ><t-button variant="outline" :loading="busy" @click="load">刷新状态</t-button
          ><t-button variant="outline" :disabled="busy" @click="check">核对节点数量</t-button
          ><t-button @click="rebuild">全量重建</t-button></t-space
        ></template
      ></AppPageHeader
    ><t-alert v-if="error" theme="error" :message="error" /><template v-if="state"
      ><t-card :bordered="false" title="同步概览"
        ><t-space break-line
          ><t-tag :theme="state.graphAvailable ? 'success' : 'danger'" variant="light">{{
            state.graphAvailable ? '图谱服务可用' : '图谱服务暂不可用'
          }}</t-tag
          ><t-tag v-for="item in state.counts" :key="item.status" variant="light"
            >{{ { PENDING: '待处理', DONE: '已同步', FAILED: '失败' }[item.status] || item.status }}
            {{ item.count }}</t-tag
          ><span v-if="state.graphStats"
            >{{ state.graphStats.nodes }} 个投影节点 · {{ state.graphStats.edges }} 条关系</span
          ></t-space
        ></t-card
      ><t-card :bordered="false" title="失败事件"
        ><div class="crm-table-wrap">
          <t-table
            row-key="id"
            :data="state.failures"
            :columns="[
              { colKey: 'sourceKind', title: '来源类型', width: 120 },
              { colKey: 'sourceId', title: '来源标识', minWidth: 220 },
              { colKey: 'attempts', title: '尝试次数', width: 100 },
              { colKey: 'errorCode', title: '状态', minWidth: 170 },
              { colKey: 'action', title: '操作', width: 100 },
            ]"
            ><template #empty>没有失败的同步事件</template
            ><template #sourceKind="{ row }">{{
              GRAPH_TYPE_LABELS[row.sourceKind] || row.sourceKind
            }}</template
            ><template #errorCode>图谱写入失败，可重试</template
            ><template #action="{ row }"
              ><t-button variant="text" @click="retry(row.id)">重试</t-button></template
            ></t-table
          >
        </div></t-card
      ><t-card :bordered="false" title="重建记录"
        ><div class="crm-table-wrap">
          <t-table
            row-key="id"
            :data="state.rebuilds"
            :columns="[
              { colKey: 'id', title: '任务标识', minWidth: 220 },
              { colKey: 'status', title: '状态', width: 150 },
              { colKey: 'processed', title: '已处理记录', width: 140 },
              { colKey: 'updatedAt', title: '更新时间', width: 190 },
              { colKey: 'action', title: '操作', width: 120 },
            ]"
            ><template #action="{ row }"
              ><t-button v-if="row.status === 'FAILED'" variant="text" @click="retryRebuild(row.id)"
                >从断点重试</t-button
              ></template
            ><template #status="{ row }">{{ rebuildLabels[row.status] || row.status }}</template
            ><template #updatedAt="{ row }">{{
              new Date(row.updatedAt).toLocaleString('zh-CN', { hour12: false })
            }}</template></t-table
          >
        </div></t-card
      ></template
    ><t-card v-if="consistency" :bordered="false" title="节点数量核对"
      ><t-alert theme="info" :message="consistency.note" />
      <div class="crm-table-wrap">
        <t-table
          row-key="kind"
          :data="consistency.items"
          :columns="[
            { colKey: 'label', title: '类型', width: 130 },
            { colKey: 'facts', title: 'MySQL 有效记录', width: 160 },
            { colKey: 'projected', title: '投影节点', width: 140 },
            { colKey: 'countsMatch', title: '核对结果', width: 160 },
          ]"
          ><template #countsMatch="{ row }"
            ><t-tag :theme="row.countsMatch ? 'success' : 'warning'" variant="light">{{
              row.countsMatch ? '数量一致' : '存在差异'
            }}</t-tag></template
          ></t-table
        >
      </div></t-card
    >
  </div>
</template>
