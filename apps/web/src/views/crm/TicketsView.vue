<script setup lang="ts">
import DocumentBindingsPanel from '@/components/crm/DocumentBindingsPanel.vue';
import { toUserMessage } from '@/utils/user-message';
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import {
  ticketsApi,
  TICKET_LABELS,
  TICKET_STATES,
  type Ticket,
  type TicketAttachment,
  type TicketRecord,
  type TicketStats,
} from '@/services/tickets';
import { crmApi } from '@/services/crm';
import { deliveryApi } from '@/services/delivery';
import { financeApi } from '@/services/finance';
import { successApi, SUCCESS_LABELS, type SuccessPlan } from '@/services/customer-success';
import RemoteRecordSelect from '@/components/crm/RemoteRecordSelect.vue';
import FormDialog from '@/components/crm/FormDialog.vue';
const auth = useAuthStore(),
  route = useRoute(),
  router = useRouter();
const can = (action: string) => auth.hasPermission('ops:ticket:' + action);
const rows = ref<Ticket[]>([]),
  total = ref(0),
  page = ref(1),
  busy = ref(false),
  error = ref(''),
  q = ref(''),
  status = ref(''),
  priority = ref(''),
  overdue = ref('');
const stats = ref<TicketStats | null>(null);
const selected = ref<Ticket | null>(null),
  drawer = ref(false),
  detailBusy = ref(false),
  tab = ref('records'),
  records = ref<TicketRecord[]>([]),
  recordPage = ref(1),
  recordTotal = ref(0),
  attachments = ref<TicketAttachment[]>([]),
  relatedSuccessPlans = ref<SuccessPlan[]>([]);
const editable = computed(
  () =>
    !!selected.value &&
    ['NEW', 'ASSIGNED', 'IN_PROGRESS', 'WAITING'].includes(selected.value.status),
);
const isOwner = computed(() => selected.value?.ownerId === auth.user?.id);
let generation = 0,
  detailGeneration = 0,
  disposed = false;
const filters = () => ({
  q: q.value || undefined,
  status: status.value || undefined,
  priority: priority.value || undefined,
  overdue: overdue.value || undefined,
});
async function load(reset = false) {
  if (reset) page.value = 1;
  const request = ++generation;
  busy.value = true;
  error.value = '';
  try {
    const [list, summary] = await Promise.all([
      ticketsApi.list({ ...filters(), page: page.value, pageSize: 20 }),
      ticketsApi.stats(filters()),
    ]);
    if (request !== generation || disposed) return;
    rows.value = list.items;
    total.value = list.total;
    stats.value = summary;
  } catch (cause) {
    if (request === generation) error.value = toUserMessage(cause, '工单加载失败');
  } finally {
    if (request === generation) busy.value = false;
  }
}
async function open(id: string) {
  const request = ++detailGeneration;
  selected.value = null;
  records.value = [];
  attachments.value = [];
  relatedSuccessPlans.value = [];
  drawer.value = true;
  detailBusy.value = true;
  error.value = '';
  recordPage.value = 1;
  try {
    const row = await ticketsApi.get(id);
    if (request !== detailGeneration || disposed) return;
    selected.value = row;
    const [historyResult, filesResult, successResult] = await Promise.allSettled([
      ticketsApi.records(id),
      ticketsApi.attachments(id),
      auth.hasPermission('ops:success:read')
        ? successApi.list({ ticketId: id, page: 1, pageSize: 20 })
        : Promise.resolve({ items: [] as SuccessPlan[] }),
    ]);
    if (request !== detailGeneration || disposed) return;
    if (historyResult.status === 'fulfilled') {
      records.value = historyResult.value.items;
      recordTotal.value = historyResult.value.total;
    } else {
      error.value = toUserMessage(historyResult.reason, '处理记录暂时无法加载');
    }
    if (filesResult.status === 'fulfilled') attachments.value = filesResult.value.items;
    else if (!error.value) error.value = toUserMessage(filesResult.reason, '工单附件暂时无法加载');
    if (successResult.status === 'fulfilled') relatedSuccessPlans.value = successResult.value.items;
    else if (!error.value)
      error.value = toUserMessage(successResult.reason, '关联客户成功计划暂时无法加载');
  } catch (cause) {
    if (request === detailGeneration) {
      error.value = toUserMessage(cause, '工单详情加载失败');
      drawer.value = false;
    }
  } finally {
    if (request === detailGeneration) detailBusy.value = false;
  }
}
async function historyPage() {
  if (!selected.value) return;
  const id = selected.value.id;
  try {
    const result = await ticketsApi.records(id, recordPage.value);
    if (selected.value?.id === id) {
      records.value = result.items;
      recordTotal.value = result.total;
    }
  } catch {
    /* HTTP feedback */
  }
}
const formVisible = ref(false),
  saving = ref(false),
  formError = ref(''),
  editing = ref<Ticket | null>(null);
const draft = reactive({
  name: '',
  description: '',
  customerId: '',
  contactId: '',
  contractId: '',
  deliveryId: '',
  priority: 'MEDIUM',
  responseDueAt: '',
  dueAt: '',
  reason: '',
});
const localDate = (value: Date | string) => new Date(value).toLocaleString('sv-SE');
const iso = (value: string) => {
  const date = new Date(value.replace(' ', 'T'));
  if (!Number.isFinite(date.getTime())) throw new Error('请填写有效时限');
  return date.toISOString();
};
async function customerOptions(q: string, page: number) {
  const result = await crmApi.list('customer', { q: q || undefined, page, pageSize: 20 });
  return {
    items: result.items.map((row) => ({ label: row.name, value: row.id })),
    total: result.total,
  };
}
async function contactOptions(q: string, page: number) {
  if (!draft.customerId || !auth.hasPermission('crm:contact:read')) return { items: [], total: 0 };
  const result = await crmApi.list('contact', {
    customerId: draft.customerId,
    q: q || undefined,
    page,
    pageSize: 20,
  });
  return {
    items: result.items.map((row) => ({ label: row.name, value: row.id })),
    total: result.total,
  };
}
async function contractOptions(q: string, page: number) {
  if (!draft.customerId || !auth.hasPermission('crm:contract:read')) return { items: [], total: 0 };
  const result = await financeApi.list('contract', {
    customerId: draft.customerId,
    excludeStatus: 'VOID',
    q: q || undefined,
    page,
    pageSize: 20,
  });
  return {
    items: result.items.map((row) => ({ label: row.name, value: row.id })),
    total: result.total,
  };
}
async function assigneeOptions(q: string, page: number) {
  if (!actionTarget.value) return { items: [], total: 0 };
  const result = await ticketsApi.assignees(actionTarget.value.id, {
    q: q || undefined,
    page,
    pageSize: 20,
  });
  return {
    items: result.items.map((row) => ({ label: row.name, value: row.id })),
    total: result.total,
  };
}
async function deliveryOptions(q: string, page: number) {
  if (!draft.contractId || !auth.hasPermission('ops:delivery:read')) return { items: [], total: 0 };
  const result = await deliveryApi.list({
    contractId: draft.contractId,
    q: q || undefined,
    page,
    pageSize: 20,
  });
  return { items: result.items.map((r) => ({ label: r.name, value: r.id })), total: result.total };
}
async function form(row: Ticket | null = null) {
  editing.value = row ? { ...row } : null;
  formError.value = '';
  Object.assign(draft, {
    name: row?.name || '',
    description: row?.description || '',
    customerId: row?.customerId || '',
    contactId: row?.contactId || '',
    contractId: row?.contractId || '',
    deliveryId: row?.deliveryId || '',
    priority: row?.priority || 'MEDIUM',
    responseDueAt: localDate(row?.responseDueAt || new Date(Date.now() + 2 * 3600000)),
    dueAt: localDate(row?.dueAt || new Date(Date.now() + 86400000)),
    reason: '',
  });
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
    const body: Record<string, unknown> = {
      name: draft.name.trim(),
      description: draft.description.trim(),
      contactId: draft.contactId || null,
      contractId: draft.contractId || null,
      deliveryId: draft.deliveryId || null,
      priority: draft.priority,
      responseDueAt: iso(draft.responseDueAt),
      dueAt: iso(draft.dueAt),
    };
    if (editing.value) {
      body.expectedVersion = editing.value.version;
      body.reason = draft.reason.trim();
    } else body.customerId = draft.customerId;
    const result = await ticketsApi.save(body, editing.value?.id);
    formVisible.value = false;
    await load();
    await open(result.id);
  } catch (cause) {
    formError.value = toUserMessage(cause, '工单保存失败');
  } finally {
    saving.value = false;
  }
}
const actionVisible = ref(false),
  actionKind = ref(''),
  actionTitle = ref(''),
  actionTarget = ref<Ticket | null>(null),
  reason = ref(''),
  ownerId = ref(''),
  confirmed = ref(false),
  rating = ref(5),
  reference = ref(''),
  comment = ref(''),
  fileId = ref('');
async function action(kind: string, title: string, attachment?: TicketAttachment) {
  if (!selected.value) return;
  actionTarget.value = { ...selected.value };
  actionKind.value = kind;
  actionTitle.value = title;
  formError.value = '';
  reason.value = '';
  ownerId.value = '';
  confirmed.value = false;
  rating.value = 5;
  reference.value = '';
  comment.value = '';
  fileId.value = attachment?.id || '';
  try {
    actionVisible.value = true;
  } catch {
    /* HTTP feedback */
  }
}
async function confirmAction() {
  if (!actionTarget.value) return;
  saving.value = true;
  formError.value = '';
  try {
    const row = actionTarget.value;
    const body: Record<string, unknown> = {
      expectedVersion: row.version,
      reason: reason.value.trim(),
    };
    let target = actionKind.value;
    if (['WAITING', 'RESOLVED', 'IN_PROGRESS'].includes(target)) {
      body.status = target;
      target = 'state';
    }
    if (target === 'assign') body.ownerId = ownerId.value;
    if (target === 'close') body.confirmed = confirmed.value;
    if (target === 'feedback') {
      delete body.reason;
      Object.assign(body, {
        confirmed: confirmed.value,
        rating: rating.value,
        reference: reference.value.trim(),
        comment: comment.value.trim(),
      });
    }
    if (target === 'removeAttachment')
      await ticketsApi.removeAttachment(row.id, fileId.value, body);
    else await ticketsApi.action(row.id, target, body);
    actionVisible.value = false;
    if (target === 'assign') {
      drawer.value = false;
      selected.value = null;
      detailGeneration++;
    } else await open(row.id);
    await load();
  } catch (cause) {
    formError.value = toUserMessage(cause, '工单操作失败');
  } finally {
    saving.value = false;
  }
}
const uploadVisible = ref(false),
  uploadFile = ref<File | null>(null),
  uploadReason = ref(''),
  uploadTarget = ref<Ticket | null>(null);
function upload() {
  if (!selected.value) return;
  uploadTarget.value = { ...selected.value };
  uploadFile.value = null;
  uploadReason.value = '';
  formError.value = '';
  uploadVisible.value = true;
}
function selectFile(event: Event) {
  uploadFile.value = (event.target as HTMLInputElement).files?.[0] || null;
}
async function saveFile() {
  if (!uploadTarget.value) return;
  saving.value = true;
  formError.value = '';
  try {
    if (!uploadFile.value || uploadFile.value.size > 10 * 1024 * 1024)
      throw new Error('请选择不超过 10 MB 的附件');
    const data = new FormData();
    data.append('file', uploadFile.value);
    data.append('expectedVersion', String(uploadTarget.value.version));
    data.append('reason', uploadReason.value.trim());
    await ticketsApi.upload(uploadTarget.value.id, data);
    uploadVisible.value = false;
    await open(uploadTarget.value.id);
    await load();
  } catch (cause) {
    formError.value = toUserMessage(cause, '附件上传失败');
  } finally {
    saving.value = false;
  }
}
const date = (value: string | null) => (value ? new Date(value).toLocaleString('zh-CN') : '未发生');
const late = (row: Ticket) =>
  !['RESOLVED', 'CLOSED'].includes(row.status) && new Date(row.dueAt).getTime() < Date.now();
onMounted(async () => {
  await load();
  if (typeof route.query.recordId === 'string') await open(route.query.recordId);
});
onBeforeUnmount(() => {
  disposed = true;
  generation++;
  detailGeneration++;
});
</script>
<template>
  <div class="doccrm-page ticket-page">
    <AppPageHeader
      title="服务工单"
      description="受理客户问题，协同处理并跟踪时限、附件、解决结论和客户反馈。"
      ><template #actions
        ><t-button v-if="can('create')" @click="form()">新建服务工单</t-button></template
      ></AppPageHeader
    ><t-alert v-if="error" theme="error" :message="error" />
    <div v-if="stats" class="ticket-metrics">
      <t-card :bordered="false" title="待处理工单"
        ><strong>{{ stats.metrics.open }}</strong
        ><small>当前范围共 {{ stats.metrics.total }} 单</small></t-card
      ><t-card :bordered="false" title="受理超时"
        ><strong>{{ stats.metrics.responseOverdue }}</strong
        ><small>尚未受理且超过指定时限</small></t-card
      ><t-card :bordered="false" title="处理超时"
        ><strong>{{ stats.metrics.resolutionOverdue }}</strong
        ><small>等待客户期间持续计时</small></t-card
      ><t-card :bordered="false" title="客户评价"
        ><strong>{{
          stats.metrics.averageRating === null
            ? '暂无'
            : Number(stats.metrics.averageRating).toFixed(1)
        }}</strong
        ><small>人工录入 {{ stats.metrics.feedbackCount }} 条，满分 5</small></t-card
      >
    </div>
    <t-card :bordered="false"
      ><div class="ticket-filters">
        <t-input
          v-model="q"
          clearable
          placeholder="搜索工单名称或编号"
          @enter="load(true)"
        /><t-select
          v-model="status"
          clearable
          :options="TICKET_STATES.map((value) => ({ label: TICKET_LABELS[value], value }))"
          placeholder="全部状态"
        /><t-select
          v-model="priority"
          clearable
          :options="
            ['HIGH', 'MEDIUM', 'LOW'].map((value) => ({ label: TICKET_LABELS[value], value }))
          "
          placeholder="全部优先级"
        /><t-select
          v-model="overdue"
          clearable
          :options="[
            { label: '受理超时', value: 'response' },
            { label: '处理超时', value: 'resolution' },
          ]"
          placeholder="时限筛选"
        /><t-button :loading="busy" @click="load(true)">查询</t-button>
      </div>
      <p v-if="stats" class="ticket-secondary">
        {{ stats.scopeNote }}<br />平均首次受理：{{
          stats.metrics.averageResponseSeconds === null
            ? '暂无记录'
            : (Number(stats.metrics.averageResponseSeconds) / 3600).toFixed(1) + ' 小时'
        }}；平均解决：{{
          stats.metrics.averageResolutionSeconds === null
            ? '暂无记录'
            : (Number(stats.metrics.averageResolutionSeconds) / 3600).toFixed(1) + ' 小时'
        }}
      </p>
      <div class="crm-table-wrap ticket-table">
        <t-table
          row-key="id"
          :data="rows"
          :loading="busy"
          :columns="[
            { colKey: 'name', title: '服务请求', minWidth: 230 },
            { colKey: 'customerName', title: '关联客户', minWidth: 170 },
            { colKey: 'status', title: '状态', width: 120 },
            { colKey: 'priority', title: '优先级', width: 90 },
            { colKey: 'ownerName', title: '负责人', width: 130 },
            { colKey: 'dueAt', title: '处理截止', minWidth: 190 },
            { colKey: 'actions', title: '操作', width: 90 },
          ]"
          ><template #name="{ row }"
            ><t-link @click="open(row.id)">{{ row.name }}</t-link></template
          ><template #status="{ row }"
            ><t-tag
              :theme="
                row.status === 'CLOSED'
                  ? 'default'
                  : row.status === 'RESOLVED'
                    ? 'success'
                    : 'primary'
              "
              variant="light"
              >{{ TICKET_LABELS[row.status] }}</t-tag
            ></template
          ><template #priority="{ row }">{{ TICKET_LABELS[row.priority] }}</template
          ><template #dueAt="{ row }"
            ><span :class="{ 'ticket-late': late(row) }">{{ date(row.dueAt) }}</span></template
          ><template #actions="{ row }"
            ><t-button variant="text" @click="open(row.id)">查看</t-button></template
          ></t-table
        >
      </div>
      <div class="ticket-mobile">
        <article v-for="row in rows" :key="row.id" @click="open(row.id)">
          <strong>{{ row.name }}</strong>
          <p>客户：{{ row.customerName }}</p>
          <p>
            {{ TICKET_LABELS[row.status] }} · {{ row.ownerName }} ·
            {{ TICKET_LABELS[row.priority] }}优先级
          </p>
          <p :class="{ 'ticket-late': late(row) }">处理截止 {{ date(row.dueAt) }}</p>
          <t-button variant="text" @click.stop="open(row.id)">查看工单</t-button>
        </article>
      </div>
      <t-pagination
        v-model="page"
        :total="total"
        :page-size="20"
        :show-page-size="false"
        @current-change="load()"
    /></t-card>
    <t-drawer
      v-model:visible="drawer"
      :header="selected?.name || '工单详情'"
      size="min(900px,100vw)"
      :footer="false"
      :close-btn="true"
      @close="detailGeneration++"
      ><t-loading :loading="detailBusy" style="width: 100%"
        ><template v-if="drawer && selected"
          ><div class="ticket-actions">
            <t-tag variant="light">{{ TICKET_LABELS[selected.status] }}</t-tag><span
              >{{ selected.ownerName }} · 第 {{ selected.version }} 版</span
            ><t-button
              v-if="editable && can('update')"
              size="small"
              variant="outline"
              @click="form(selected)"
              >编辑工单</t-button
            ><t-button
              v-if="editable && can('assign')"
              size="small"
              variant="outline"
              @click="action('assign', '分配或转派工单')"
              >分配 / 转派</t-button
            ><t-button
              v-if="['NEW', 'ASSIGNED'].includes(selected.status) && can('accept') && isOwner"
              size="small"
              @click="action('accept', '确认受理工单')"
              >受理工单</t-button
            ><template v-if="isOwner && can('update')"
              ><t-button
                v-if="['IN_PROGRESS', 'RESOLVED'].includes(selected.status)"
                size="small"
                variant="outline"
                @click="
                  action(
                    selected.status === 'RESOLVED' ? 'IN_PROGRESS' : 'WAITING',
                    selected.status === 'RESOLVED' ? '重新处理' : '等待客户',
                  )
                "
                >{{ selected.status === 'RESOLVED' ? '重新处理' : '等待客户' }}</t-button
              ><t-button
                v-if="selected.status === 'WAITING'"
                size="small"
                @click="action('IN_PROGRESS', '继续处理')"
                >继续处理</t-button
              ><t-button
                v-if="['IN_PROGRESS', 'WAITING'].includes(selected.status)"
                size="small"
                @click="action('RESOLVED', '登记解决结论')"
                >登记解决</t-button
              ></template
            ><t-button
              v-if="selected.status === 'RESOLVED' && can('close')"
              size="small"
              @click="action('close', '确认关闭工单')"
              >关闭工单</t-button
            ><t-button
              v-if="selected.status === 'CLOSED' && !selected.feedbackAt && can('feedback')"
              size="small"
              @click="action('feedback', '登记客户评价')"
              >登记客户评价</t-button
            >
          </div>

          <p class="ticket-description">{{ selected.description }}</p>
          <dl class="ticket-details">
            <div>
              <dt>受理截止</dt>
              <dd>{{ date(selected.responseDueAt) }}</dd>
            </div>
            <div>
              <dt>处理截止</dt>
              <dd>{{ date(selected.dueAt) }}</dd>
            </div>
            <div>
              <dt>首次受理</dt>
              <dd>{{ date(selected.firstResponseAt) }}</dd>
            </div>
            <div>
              <dt>关闭时间</dt>
              <dd>{{ date(selected.closedAt) }}</dd>
            </div>
          </dl>
          <t-space break-line
            ><t-button
              variant="text"
              size="small"
              @click="
                router.push({ path: '/crm/customers', query: { recordId: selected.customerId } })
              "
              >客户：{{ selected.customerName || '查看客户' }}</t-button
            ><t-button
              v-if="selected.contactId"
              variant="text"
              size="small"
              @click="
                router.push({ path: '/crm/contacts', query: { recordId: selected.contactId } })
              "
              >联系人：{{ selected.contactName || '查看联系人' }}</t-button
            ><t-button
              v-if="selected.contractId"
              variant="text"
              size="small"
              @click="
                router.push({
                  path: '/finance/contracts',
                  query: { recordId: selected.contractId },
                })
              "
              >合同：{{ selected.contractName || '查看合同' }}</t-button
            ><t-button
              v-if="selected.deliveryId"
              variant="text"
              size="small"
              @click="router.push({ path: '/delivery', query: { recordId: selected.deliveryId } })"
              >交付：{{ selected.deliveryName || '查看交付项目' }}</t-button
            ><t-button
              v-if="auth.hasPermission('graph:read')"
              variant="text"
              size="small"
              @click="
                router.push({ path: '/graph', query: { kind: 'ticket', recordId: selected.id } })
              "
              >工单关系图谱</t-button
            ></t-space
          ><t-alert
            v-if="selected.resolution"
            theme="success"
            :message="'解决结论：' + selected.resolution"
          /><t-card v-if="selected.feedbackAt" :bordered="false" title="人工登记的客户评价"
            ><p>{{ selected.feedbackRating }} / 5 · {{ selected.feedbackReference }}</p>
            <p>{{ selected.feedbackComment }}</p>
            <small>{{ date(selected.feedbackAt) }}</small></t-card
          ><t-tabs v-model="tab"
            ><t-tab-panel value="collaborative" label="协同文档"
              ><DocumentBindingsPanel
                v-if="drawer && selected?.id && tab === 'collaborative'"
                :key="'ticket:' + selected.id"
                :show-local-documents="false"
                business-type="ticket"
                :business-id="selected.id"
                :can-manage="can('update') && editable" /></t-tab-panel
            ><t-tab-panel value="records" label="处理记录"
              ><t-button
                v-if="editable && can('update')"
                variant="outline"
                @click="action('records', '新增处理记录')"
                >新增处理记录</t-button
              >
              <article v-for="record in records" :key="record.id" class="ticket-record">
                <small
                  >{{ record.actorName }} · 第 {{ record.version }} 版 ·
                  {{ date(record.createdAt) }}</small
                >
                <p>{{ record.content }}</p>
                <t-tag v-if="record.kind === 'FEEDBACK'" variant="light">人工登记客户反馈</t-tag>
              </article>
              <t-pagination
                v-if="recordTotal > 20"
                v-model="recordPage"
                :total="recordTotal"
                :page-size="20"
                :show-page-size="false"
                @current-change="historyPage" /></t-tab-panel
            ><t-tab-panel
              v-if="auth.hasPermission('ops:success:read')"
              value="success"
              label="客户成功计划"
              ><article v-for="plan in relatedSuccessPlans" :key="plan.id" class="ticket-record">
                <t-link
                  @click="router.push({ path: '/customer-success', query: { recordId: plan.id } })"
                  >{{ plan.name }}</t-link
                >
                <p>
                  {{ SUCCESS_LABELS[plan.status] || plan.status }} ·
                  {{ SUCCESS_LABELS[plan.health] || plan.health }}
                </p>
              </article>
              <p v-if="!relatedSuccessPlans.length">暂无关联客户成功计划。</p></t-tab-panel
            ><t-tab-panel value="attachments" label="工单附件"
              ><t-button v-if="editable && can('update')" variant="outline" @click="upload"
                >上传工单附件</t-button
              >
              <p class="ticket-secondary">
                支持 TXT、Office、PDF 和截图，单个不超过 10 MB；附件按当前工单权限下载。
              </p>
              <article v-for="file in attachments" :key="file.id" class="ticket-record">
                <strong>{{ file.originalName }}</strong>
                <p>{{ (file.byteSize / 1024).toFixed(1) }} KB · {{ date(file.createdAt) }}</p>
                <t-space
                  ><t-button
                    variant="text"
                    @click="ticketsApi.download(selected.id, file).catch(() => {})"
                    >下载附件</t-button
                  ><t-button
                    v-if="editable && can('update')"
                    theme="danger"
                    variant="text"
                    @click="action('removeAttachment', '删除工单附件', file)"
                    >删除附件</t-button
                  ></t-space
                >
              </article>
              <p v-if="!attachments.length">暂无附件</p></t-tab-panel
            ></t-tabs
          ></template
        ></t-loading
      ></t-drawer
    >
    <FormDialog
      v-model:visible="formVisible"
      :title="editing ? '编辑服务工单' : '新建服务工单'"
      :busy="saving"
      @confirm="save"
      ><t-alert v-if="formError" theme="error" :message="formError" /><t-form label-align="top"
        ><t-form-item label="工单名称"
          ><t-input v-model="draft.name" :maxlength="191" /></t-form-item
        ><t-form-item label="问题描述"
          ><t-textarea v-model="draft.description" :maxlength="10000" /></t-form-item
        ><t-form-item label="客户"
          ><RemoteRecordSelect
            v-model="draft.customerId"
            :disabled="!!editing"
            scope-key="ticket-customers"
            :load-page="customerOptions"
            @update:model-value="
              draft.contactId = '';
              draft.contractId = '';
              draft.deliveryId = '';
            "
            placeholder="搜索工单客户" /></t-form-item
        ><t-form-item label="联系人（可选）"
          ><RemoteRecordSelect
            v-model="draft.contactId"
            :scope-key="draft.customerId"
            :load-page="contactOptions"
            placeholder="搜索当前客户联系人" /></t-form-item
        ><t-form-item label="合同（可选）"
          ><RemoteRecordSelect
            v-model="draft.contractId"
            :scope-key="draft.customerId"
            :load-page="contractOptions"
            @update:model-value="draft.deliveryId = ''"
            placeholder="搜索当前客户合同" /></t-form-item
        ><t-form-item label="关联交付项目（可选）"
          ><RemoteRecordSelect
            v-model="draft.deliveryId"
            :scope-key="draft.contractId"
            :load-page="deliveryOptions"
            placeholder="搜索该合同的授权交付项目" /></t-form-item
        ><t-form-item label="优先级"
          ><t-select
            v-model="draft.priority"
            :options="
              ['LOW', 'MEDIUM', 'HIGH'].map((value) => ({ label: TICKET_LABELS[value], value }))
            " /></t-form-item
        ><t-form-item label="受理截止"
          ><t-date-picker
            v-model="draft.responseDueAt"
            enable-time-picker
            allow-input /></t-form-item
        ><t-form-item label="处理截止"
          ><t-date-picker v-model="draft.dueAt" enable-time-picker allow-input /></t-form-item
        ><t-form-item v-if="editing" label="修改原因"
          ><t-textarea v-model="draft.reason" :maxlength="2000" /></t-form-item></t-form
    ></FormDialog>
    <FormDialog
      v-model:visible="actionVisible"
      :title="actionTitle"
      :busy="saving"
      @confirm="confirmAction"
      ><t-alert v-if="formError" theme="error" :message="formError" /><t-form label-align="top"
        ><t-form-item v-if="actionKind === 'assign'" label="接收人"
          ><RemoteRecordSelect
            v-model="ownerId"
            :scope-key="actionTarget?.id || ''"
            :load-page="assigneeOptions"
            placeholder="搜索有权读取关联资料的人员"
          />
          <p class="ticket-secondary">
            候选按当前授权范围分页，转派后需由新负责人受理。
          </p></t-form-item
        ><template v-if="actionKind === 'feedback'"
          ><t-form-item label="客户评价（1–5）"
            ><t-input-number v-model="rating" :min="1" :max="5" :decimal-places="0" /></t-form-item
          ><t-form-item label="反馈来源或凭证编号"
            ><t-input
              v-model="reference"
              :maxlength="191"
              placeholder="例如客户邮件或电话记录编号" /></t-form-item
          ><t-form-item label="客户意见"
            ><t-textarea v-model="comment" :maxlength="2000" /></t-form-item></template
        ><t-form-item v-else label="处理说明或确认结论"
          ><t-textarea v-model="reason" :maxlength="2000" /></t-form-item
        ><t-checkbox v-if="['close', 'feedback'].includes(actionKind)" v-model="confirmed"
          >我已核对记录，确认{{
            actionKind === 'close' ? '关闭工单' : '人工登记此客户反馈'
          }}</t-checkbox
        ></t-form
      ></FormDialog
    >
    <FormDialog
      v-model:visible="uploadVisible"
      title="上传工单附件"
      :busy="saving"
      @confirm="saveFile"
      ><t-alert v-if="formError" theme="error" :message="formError" /><input
        type="file"
        accept=".txt,.docx,.xlsx,.pdf,.png,.jpg,.jpeg"
        @change="selectFile" /><t-form-item label="附件说明"
        ><t-textarea v-model="uploadReason" :maxlength="2000" /></t-form-item
    ></FormDialog>
  </div>
</template>
<style scoped>
.ticket-metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
}
.ticket-metrics strong {
  font-size: var(--crm-font-number);
  display: block;
  line-height: 1.4;
}
.ticket-metrics small,
.ticket-secondary {
  display: block;
  font-size: var(--crm-font-caption);
  line-height: 1.8;
  color: var(--td-text-color-secondary);
}
.ticket-filters {
  display: grid;
  grid-template-columns: minmax(160px, 2fr) repeat(3, minmax(100px, 1fr)) auto;
  gap: 12px;
  margin-bottom: 16px;
}
.ticket-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 20px;
}
.ticket-description,
.ticket-record p {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.8;
}
.ticket-details {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}
.ticket-details dt {
  font-size: var(--crm-font-caption);
  color: var(--td-text-color-secondary);
}
.ticket-details dd {
  margin: 6px 0;
}
.ticket-record {
  padding: 20px 0;
  border-bottom: 1px solid var(--td-component-border);
}
.ticket-late {
  color: var(--td-error-color);
}
.ticket-mobile {
  display: none;
}
@media (max-width: 1100px) {
  .ticket-metrics {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .ticket-filters {
    grid-template-columns: 1fr 1fr;
  }
}
@media (max-width: 600px) {
  .ticket-filters {
    grid-template-columns: minmax(0, 1fr);
  }
  .ticket-table {
    display: none;
  }
  .ticket-mobile {
    display: block;
  }
  .ticket-mobile article {
    padding: 16px 0;
    border-bottom: 1px solid var(--td-component-border);
  }
  .ticket-mobile p {
    font-size: var(--crm-font-caption);
    line-height: 1.8;
  }
  .ticket-details {
    grid-template-columns: 1fr;
  }
  .ticket-metrics {
    gap: 10px;
  }
  .ticket-metrics strong {
    font-size: var(--crm-font-title);
  }
}

.ticket-metrics strong {
  color: var(--td-brand-color);
  font-variant-numeric: tabular-nums;
}
.ticket-filters {
  padding: 16px;
  background: var(--crm-neutral-soft);
  border: 1px solid var(--td-border-level-1-color);
  border-radius: var(--crm-radius-control);
}
.ticket-record {
  padding: 18px;
  margin-top: 12px;
  background: var(--crm-neutral-soft);
  border: 1px solid var(--td-border-level-1-color);
  border-radius: var(--crm-radius-control);
}
</style>
