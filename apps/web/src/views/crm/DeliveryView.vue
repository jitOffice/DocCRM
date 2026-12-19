<script setup lang="ts">
import { toUserMessage } from '@/utils/user-message';
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import {
  deliveryApi,
  DELIVERY_LABELS,
  DELIVERY_ACTIONS,
  type DeliveryProject,
  type DeliveryMilestone,
} from '@/services/delivery';
import DeliveryHandoverPanel from '@/components/crm/DeliveryHandoverPanel.vue';
import RemoteRecordSelect from '@/components/crm/RemoteRecordSelect.vue';
import DocumentBindingsPanel from '@/components/crm/DocumentBindingsPanel.vue';
import { financeApi } from '@/services/finance';
import { ticketsApi, TICKET_LABELS, type Ticket } from '@/services/tickets';
import LocalDocumentsPanel from '@/components/crm/LocalDocumentsPanel.vue';
import FormDialog from '@/components/crm/FormDialog.vue';
import { displayEnum, formatDisplayDateTime } from '@/utils/display';
const auth = useAuthStore(),
  route = useRoute(),
  router = useRouter();
const can = (action: string) => auth.hasPermission('ops:delivery:' + action);
const rows = ref<DeliveryProject[]>([]),
  total = ref(0),
  page = ref(1),
  search = ref(''),
  busy = ref(false),
  error = ref('');
const selected = ref<DeliveryProject | null>(null),
  milestones = ref<DeliveryMilestone[]>([]),
  progress = ref(0),
  relatedTickets = ref<Ticket[]>([]),
  contractName = ref(''),
  drawer = ref(false),
  tab = ref('tasks');
const history = ref<
  { id: string; summary: string; createdAt: string; metadata: Record<string, unknown> }[]
>([]);
let detailGeneration = 0;
const formVisible = ref(false),
  saving = ref(false),
  formError = ref('');
async function contractOptions(q: string, page: number) {
  const result = await financeApi.list('contract', {
    status: 'SIGNED',
    q: q || undefined,
    page,
    pageSize: 20,
  });
  return {
    items: result.items.map((row) => ({ label: row.name, value: row.id })),
    total: result.total,
  };
}
const draft = reactive({ name: '', contractId: '', startDate: '', dueDate: '', description: '' });
const taskVisible = ref(false);
const task = reactive({ name: '', dueDate: '' });
const actionVisible = ref(false),
  actionStatus = ref(''),
  actionReason = ref(''),
  acceptance = ref(''),
  taskProgress = ref(0),
  actionTask = ref<DeliveryMilestone | null>(null);
const projectTransitions: Record<string, string[]> = {
  PLANNED: ['ACTIVE', 'CANCELLED'],
  ACTIVE: ['BLOCKED', 'ACCEPTED', 'CANCELLED'],
  BLOCKED: ['ACTIVE', 'CANCELLED'],
};
const taskTransitions: Record<string, string[]> = {
  TODO: ['IN_PROGRESS', 'BLOCKED', 'CANCELLED'],
  IN_PROGRESS: ['SUBMITTED', 'BLOCKED', 'CANCELLED'],
  BLOCKED: ['IN_PROGRESS', 'CANCELLED'],
  SUBMITTED: ['ACCEPTED', 'IN_PROGRESS', 'BLOCKED'],
};
const nextStates = computed(() =>
  selected.value
    ? (projectTransitions[selected.value.status] || []).filter((status) =>
        can(status === 'ACCEPTED' ? 'accept' : 'update'),
      )
    : [],
);
async function load() {
  busy.value = true;
  error.value = '';
  try {
    const result = await deliveryApi.list({
      q: search.value || undefined,
      page: page.value,
      pageSize: 20,
    });
    rows.value = result.items;
    total.value = result.total;
  } catch (cause) {
    error.value = toUserMessage(cause, '加载失败');
  } finally {
    busy.value = false;
  }
}
async function open(id: string) {
  const request = ++detailGeneration;
  busy.value = true;
  error.value = '';
  progress.value = 0;
  milestones.value = [];
  history.value = [];
  relatedTickets.value = [];
  contractName.value = '';
  try {
    const project = await deliveryApi.get(id);
    if (request !== detailGeneration) return;
    selected.value = project;
    drawer.value = true;
    const [tasks, events, contract, tickets] = await Promise.allSettled([
      deliveryApi.milestones(id),
      deliveryApi.history(id),
      financeApi.get('contract', project.contractId),
      auth.hasPermission('ops:ticket:read')
        ? ticketsApi.list({ deliveryId: id, page: 1, pageSize: 20 })
        : Promise.resolve({ items: [] as Ticket[] }),
    ]);
    if (request !== detailGeneration) return;
    if (tasks.status === 'fulfilled') {
      milestones.value = tasks.value.items;
      progress.value = tasks.value.progress;
    } else error.value = toUserMessage(tasks.reason, '交付任务暂时无法加载');
    if (events.status === 'fulfilled') history.value = events.value.items;
    else if (!error.value) error.value = toUserMessage(events.reason, '交付记录暂时无法加载');
    contractName.value =
      contract.status === 'fulfilled' ? contract.value.name : '关联合同当前不可查看';
    if (tickets.status === 'fulfilled') relatedTickets.value = tickets.value.items;
    else if (!error.value) error.value = toUserMessage(tickets.reason, '关联服务工单暂时无法加载');
  } catch (cause) {
    if (request === detailGeneration) error.value = toUserMessage(cause, '详情加载失败');
  } finally {
    if (request === detailGeneration) busy.value = false;
  }
}
async function create() {
  formError.value = '';
  Object.assign(draft, { name: '', contractId: '', startDate: '', dueDate: '', description: '' });
  try {
    formVisible.value = true;
  } catch {
    /* HTTP feedback */
  }
}
async function save() {
  saving.value = true;
  formError.value = '';
  try {
    if (!draft.name.trim() || !draft.contractId || !draft.startDate || !draft.dueDate)
      throw new Error('请完整填写交付名称、合同及日期');
    const row = await deliveryApi.create({ ...draft, name: draft.name.trim() });
    formVisible.value = false;
    await load();
    await open(row.id);
  } catch (cause) {
    formError.value = toUserMessage(cause, '保存失败');
  } finally {
    saving.value = false;
  }
}
function addTask() {
  task.name = '';
  task.dueDate = selected.value?.dueDate || '';
  formError.value = '';
  taskVisible.value = true;
}
async function saveTask() {
  if (!selected.value) return;
  saving.value = true;
  formError.value = '';
  try {
    await deliveryApi.addMilestone(selected.value, task.name.trim(), task.dueDate);
    taskVisible.value = false;
    await open(selected.value.id);
  } catch (cause) {
    formError.value = toUserMessage(cause, '保存失败');
  } finally {
    saving.value = false;
  }
}
function state(status: string, row: DeliveryMilestone | null = null) {
  actionStatus.value = status;
  actionTask.value = row;
  actionReason.value = '';
  acceptance.value = '';
  taskProgress.value = ['SUBMITTED', 'ACCEPTED'].includes(status) ? 100 : row?.progress || 0;
  formError.value = '';
  actionVisible.value = true;
}
async function confirmState() {
  if (!selected.value) return;
  saving.value = true;
  formError.value = '';
  try {
    if (actionReason.value.trim().length < 2) throw new Error('请填写操作原因或验收结论');
    if (actionTask.value)
      await deliveryApi.milestoneState(
        actionTask.value,
        actionStatus.value,
        taskProgress.value,
        actionReason.value.trim(),
        acceptance.value,
      );
    else
      await deliveryApi.state(
        selected.value,
        actionStatus.value,
        actionReason.value.trim(),
        acceptance.value,
      );
    actionVisible.value = false;
    await open(selected.value.id);
    await load();
  } catch (cause) {
    formError.value = toUserMessage(cause, '状态更新失败');
  } finally {
    saving.value = false;
  }
}
onMounted(async () => {
  await load();
  if (typeof route.query.recordId === 'string') await open(route.query.recordId);
});
</script>
<template>
  <div class="doccrm-page">
    <AppPageHeader
      title="交付项目"
      description="从已签署合同建立计划，跟踪任务、问题、资料与验收材料。"
      ><template #actions
        ><t-button v-if="can('create')" @click="create">新建交付项目</t-button></template
      ></AppPageHeader
    ><t-alert v-if="error" theme="error" :message="error" /><t-card :bordered="false"
      ><div class="delivery-toolbar">
        <t-input
          v-model="search"
          placeholder="搜索交付项目"
          clearable
          @enter="
            page = 1;
            load();
          "
        /><t-button
          :loading="busy"
          @click="
            page = 1;
            load();
          "
          >查询</t-button
        >
      </div>
      <div class="crm-table-wrap">
        <t-table
          row-key="id"
          :data="rows"
          :loading="busy"
          :columns="[
            { colKey: 'name', title: '项目', minWidth: 220 },
            { colKey: 'status', title: '状态', width: 120 },
            { colKey: 'dueDate', title: '计划截止日', width: 140 },
            { colKey: 'actions', title: '操作', width: 100 },
          ]"
          ><template #name="{ row }"
            ><t-link @click="open(row.id)">{{ row.name }}</t-link></template
          ><template #status="{ row }">{{
            DELIVERY_LABELS[row.status] || displayEnum(row.status, '状态待确认')
          }}</template
          ><template #actions="{ row }"
            ><t-button variant="text" @click="open(row.id)">查看</t-button></template
          ></t-table
        >
      </div>
      <t-pagination
        v-model="page"
        :total="total"
        :page-size="20"
        :show-page-size="false"
        @current-change="load"
    /></t-card>
    <t-drawer
      v-model:visible="drawer"
      :header="selected?.name || '交付详情'"
      size="min(900px,100vw)"
      :footer="false"
      :close-btn="true"
      ><template v-if="drawer && selected"
        ><div class="delivery-actions">
          <t-tag>{{
            DELIVERY_LABELS[selected.status] || displayEnum(selected.status, '状态待确认')
          }}</t-tag><span>第 {{ selected.version }} 版</span
          ><t-button
            v-for="status in nextStates"
            :key="status"
            size="small"
            variant="outline"
            @click="state(status)"
            >{{ DELIVERY_ACTIONS[status] }}</t-button
          >
        </div>
        <p>{{ selected.startDate }} 至 {{ selected.dueDate }}</p>
        <p>{{ selected.description }}</p>
        <t-progress :percentage="progress" />
        <p v-if="selected.acceptanceReference">验收材料：{{ selected.acceptanceReference }}</p>
        <t-space
          ><t-button
            size="small"
            variant="text"
            @click="
              router.push({ path: '/finance/contracts', query: { recordId: selected.contractId } })
            "
            >关联合同：{{ contractName || '正在读取合同信息' }}</t-button
          ><t-button
            v-if="auth.hasPermission('graph:read')"
            size="small"
            variant="text"
            @click="
              router.push({ path: '/graph', query: { kind: 'delivery', recordId: selected.id } })
            "
            >交付关系图谱</t-button
          ></t-space
        ><DeliveryHandoverPanel
          :project="selected"
          @changed="
            open(selected.id);
            load();
          "
        /><t-tabs v-model="tab"
          ><t-tab-panel value="tasks" label="交付任务与问题"
            ><t-button
              v-if="can('update') && !['ACCEPTED', 'CANCELLED'].includes(selected.status)"
              variant="outline"
              @click="addTask"
              >新增交付任务</t-button
            >
            <article v-for="row in milestones" :key="row.id" class="delivery-task">
              <strong>{{ row.name }}</strong>
              <p>
                {{ DELIVERY_LABELS[row.status] || displayEnum(row.status, '状态待确认') }} ·
                {{ row.progress }}% · {{ row.dueDate }}
              </p>
              <t-alert v-if="row.issue" theme="warning" :message="row.issue" />
              <p v-if="row.acceptanceReference">验收材料：{{ row.acceptanceReference }}</p>
              <t-space break-line
                ><t-button
                  v-for="status in (taskTransitions[row.status] || []).filter((value) =>
                    can(value === 'ACCEPTED' ? 'accept' : 'update'),
                  )"
                  :key="status"
                  size="small"
                  variant="text"
                  @click="state(status, row)"
                  >{{ DELIVERY_ACTIONS[status] }}</t-button
                ></t-space
              >
            </article>
            <p v-if="!milestones.length">尚未建立交付任务。</p></t-tab-panel
          ><t-tab-panel value="tickets" label="关联服务工单"
            ><article v-for="ticket in relatedTickets" :key="ticket.id" class="delivery-task">
              <t-link
                @click="router.push({ path: '/service/tickets', query: { recordId: ticket.id } })"
                >{{ ticket.name }}</t-link
              >
              <p>{{ ticket.customerName }} · {{ TICKET_LABELS[ticket.status] || '处理中' }}</p>
            </article>
            <p v-if="!relatedTickets.length">暂无关联服务工单。</p></t-tab-panel
          ><t-tab-panel value="documents" label="交付资料"
            ><DocumentBindingsPanel
              v-if="drawer && selected?.id"
              :key="'delivery:' + selected.id"
              :show-local-documents="false"
              business-type="delivery"
              :business-id="selected.id"
              :can-manage="can('update')" /><LocalDocumentsPanel
              business-type="delivery"
              :business-id="selected.id"
              :can-manage="can('update')" /></t-tab-panel
          ><t-tab-panel value="history" label="交付记录"
            ><article v-for="event in history" :key="event.id" class="delivery-task">
              <strong>{{ event.summary }}</strong>
              <p>{{ formatDisplayDateTime(event.createdAt) }}</p>
              <p>{{ event.metadata.reason || '已记录本次业务变更' }}</p>
            </article></t-tab-panel
          ></t-tabs
        ></template
      ></t-drawer
    >
    <FormDialog v-model:visible="formVisible" title="新建交付项目" :busy="saving" @confirm="save"
      ><t-alert v-if="formError" theme="error" :message="formError" /><t-form label-align="top"
        ><t-form-item label="项目名称"
          ><t-input v-model="draft.name" :maxlength="191" /></t-form-item
        ><t-form-item label="已签署合同"
          ><RemoteRecordSelect
            v-model="draft.contractId"
            scope-key="signed-contracts"
            :load-page="contractOptions"
            placeholder="搜索已授权的已签署合同" /></t-form-item
        ><t-form-item label="计划开始日"
          ><t-date-picker v-model="draft.startDate" allow-input /></t-form-item
        ><t-form-item label="计划截止日"
          ><t-date-picker v-model="draft.dueDate" allow-input /></t-form-item
        ><t-form-item label="交付说明"
          ><t-textarea v-model="draft.description" :maxlength="10000" /></t-form-item></t-form
    ></FormDialog>
    <FormDialog
      v-model:visible="taskVisible"
      title="新增交付任务"
      :busy="saving"
      @confirm="saveTask"
      ><t-alert v-if="formError" theme="error" :message="formError" /><t-form label-align="top"
        ><t-form-item label="任务名称"><t-input v-model="task.name" :maxlength="191" /></t-form-item
        ><t-form-item label="任务截止日"
          ><t-date-picker v-model="task.dueDate" allow-input /></t-form-item></t-form
    ></FormDialog>
    <FormDialog
      v-model:visible="actionVisible"
      :title="DELIVERY_ACTIONS[actionStatus] || '确认操作'"
      :busy="saving"
      @confirm="confirmState"
      ><t-alert v-if="formError" theme="error" :message="formError" /><t-form label-align="top"
        ><t-form-item v-if="actionTask" label="实际任务进度（%）"
          ><t-input-number v-model="taskProgress" :min="0" :max="100" /></t-form-item
        ><t-form-item label="操作原因或验收结论"
          ><t-textarea v-model="actionReason" :maxlength="2000" /></t-form-item
        ><t-form-item v-if="actionStatus === 'ACCEPTED'" label="真实验收材料编号"
          ><t-input v-model="acceptance" :maxlength="191" /></t-form-item></t-form
    ></FormDialog>
  </div>
</template>
<style scoped>
.delivery-toolbar,
.delivery-actions {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 20px;
  align-items: center;
}
.delivery-toolbar .t-input__wrap {
  max-width: 360px;
}
.delivery-task {
  padding: 20px 0;
  border-bottom: 1px solid var(--td-component-border);
}
.delivery-task p {
  line-height: 1.8;
  color: var(--td-text-color-secondary);
}

.delivery-toolbar {
  padding: 16px;
  background: var(--crm-neutral-soft);
  border: 1px solid var(--td-border-level-1-color);
  border-radius: var(--crm-radius-control);
}
.delivery-task {
  padding: 18px;
  margin: 12px 0;
  background: var(--crm-neutral-soft);
  border: 1px solid var(--td-border-level-1-color);
  border-radius: var(--crm-radius-control);
}
</style>
