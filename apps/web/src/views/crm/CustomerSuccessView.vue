<script setup lang="ts">
import DocumentBindingsPanel from '@/components/crm/DocumentBindingsPanel.vue';
import { toUserMessage } from '@/utils/user-message';
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { successApi, SUCCESS_LABELS, type SuccessPlan } from '@/services/customer-success';
import { displayEnum, formatDisplayDateTime } from '@/utils/display';
import { crmApi } from '@/services/crm';
import { ticketsApi } from '@/services/tickets';
import { financeApi } from '@/services/finance';
import SuccessLinkRepair from '@/components/crm/SuccessLinkRepair.vue';
import { formatCurrency } from '@/utils/money';
import RemoteRecordSelect from '@/components/crm/RemoteRecordSelect.vue';
import FormDialog from '@/components/crm/FormDialog.vue';
const auth = useAuthStore(),
  route = useRoute(),
  router = useRouter();
const can = (action: string) => auth.hasPermission('ops:success:' + action);
const rows = ref<SuccessPlan[]>([]),
  total = ref(0),
  page = ref(1),
  q = ref(''),
  status = ref(''),
  busy = ref(false),
  error = ref(''),
  summary = ref<Awaited<ReturnType<typeof successApi.stats>> | null>(null);
const selected = ref<SuccessPlan | null>(null),
  drawer = ref(false),
  history = ref<
    { id: string; createdAt: string; metadata: { reason?: string; assessment?: string } }[]
  >([]),
  relationNames = ref<Record<string, string>>({});
const openPlan = computed(
  () => !!selected.value && !['WON', 'LOST', 'CANCELLED'].includes(selected.value.status),
);
async function load() {
  busy.value = true;
  error.value = '';
  try {
    const [list, stats] = await Promise.all([
      successApi.list({
        q: q.value || undefined,
        status: status.value || undefined,
        page: page.value,
        pageSize: 20,
      }),
      successApi.stats(),
    ]);
    rows.value = list.items;
    total.value = list.total;
    summary.value = stats;
  } catch (cause) {
    error.value = toUserMessage(cause, '计划加载失败');
  } finally {
    busy.value = false;
  }
}
let request = 0;
async function open(id: string) {
  const generation = ++request;
  busy.value = true;
  error.value = '';
  relationNames.value = {};
  try {
    const row = await successApi.get(id);
    if (generation !== request) return;
    selected.value = row;
    drawer.value = true;
    const name = async (load: (() => Promise<{ name: string }>) | null) => {
      if (!load) return '';
      try {
        return (await load()).name;
      } catch {
        return '关联资料当前不可查看';
      }
    };
    const [events, customer, contract, ticket, opportunity, task, outcomeContract] =
      await Promise.all([
        successApi.history(id).catch(() => null),
        name(() => crmApi.get('customer', row.customerId)),
        name(row.contractId ? () => financeApi.get('contract', row.contractId!) : null),
        name(row.ticketId ? () => ticketsApi.get(row.ticketId!) : null),
        name(row.opportunityId ? () => crmApi.get('opportunity', row.opportunityId!) : null),
        name(row.taskId ? () => crmApi.get('task', row.taskId!) : null),
        name(
          row.outcomeContractId ? () => financeApi.get('contract', row.outcomeContractId!) : null,
        ),
      ]);
    if (generation !== request) return;
    history.value = events?.items || [];
    relationNames.value = { customer, contract, ticket, opportunity, task, outcomeContract };
  } catch (cause) {
    error.value = toUserMessage(cause, '详情加载失败');
  } finally {
    if (generation === request) busy.value = false;
  }
}
const formVisible = ref(false),
  saving = ref(false),
  formError = ref(''),
  editing = ref<SuccessPlan | null>(null);
const draft = reactive({
  name: '',
  customerId: '',
  contractId: '',
  ticketId: '',
  kind: 'RENEWAL',
  health: 'WATCH',
  assessment: '',
  targetDate: '',
  nextFollowUpAt: '',
  expectedAmount: '0.00',
  currency: 'CNY',
  reason: '',
});
const options = (values: string[]) =>
  values.map((value) => ({ value, label: SUCCESS_LABELS[value] || value }));
async function customerOptions(q: string, page: number) {
  const result = await crmApi.list('customer', { q: q || undefined, page, pageSize: 20 });
  return { items: result.items.map((r) => ({ label: r.name, value: r.id })), total: result.total };
}
async function contractOptions(q: string, page: number) {
  if (!draft.customerId || !auth.hasPermission('crm:contract:read')) return { items: [], total: 0 };
  const result = await financeApi.list('contract', {
    customerId: draft.customerId,
    signedOnly: 'true',
    q: q || undefined,
    page,
    pageSize: 20,
  });
  return { items: result.items.map((r) => ({ label: r.name, value: r.id })), total: result.total };
}
async function outcomeOptions(q: string, page: number) {
  if (!actionTarget.value) return { items: [], total: 0 };
  const result = await financeApi.list('contract', {
    customerId: actionTarget.value.customerId,
    signedOnly: 'true',
    availableOutcome: 'true',
    excludeId: actionTarget.value.contractId || undefined,
    q: q || undefined,
    page,
    pageSize: 20,
  });
  return { items: result.items.map((r) => ({ label: r.name, value: r.id })), total: result.total };
}
async function ticketOptions(q: string, page: number) {
  if (!draft.customerId || !auth.hasPermission('ops:ticket:read')) return { items: [], total: 0 };
  const result = await ticketsApi.list({
    customerId: draft.customerId,
    ...(draft.contractId ? { contractId: draft.contractId } : { withoutContract: 'true' }),
    q: q || undefined,
    page,
    pageSize: 20,
  });
  return { items: result.items.map((r) => ({ label: r.name, value: r.id })), total: result.total };
}
async function form(row: SuccessPlan | null = null) {
  editing.value = row ? { ...row } : null;
  formError.value = '';
  Object.assign(draft, {
    name: row?.name || '',
    customerId: row?.customerId || '',
    contractId: row?.contractId || '',
    ticketId: row?.ticketId || '',
    kind: row?.kind || 'RENEWAL',
    health: row?.health || 'WATCH',
    assessment: row?.assessment || '',
    targetDate: row?.targetDate || '',
    nextFollowUpAt: new Date(row?.nextFollowUpAt || Date.now() + 86400000).toLocaleString('sv-SE'),
    expectedAmount: row?.expectedAmount || '0.00',
    currency: row?.currency || 'CNY',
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
      ...draft,
      contractId: draft.contractId || null,
      ticketId: draft.ticketId || null,
      nextFollowUpAt: new Date(draft.nextFollowUpAt.replace(' ', 'T')).toISOString(),
    };
    if (editing.value) {
      delete body.customerId;
      body.expectedVersion = editing.value.version;
    } else delete body.reason;
    const row = await successApi.save(body, editing.value?.id);
    formVisible.value = false;
    await load();
    await open(row.id);
  } catch (cause) {
    formError.value = toUserMessage(cause, '保存失败');
  } finally {
    saving.value = false;
  }
}
const actionVisible = ref(false),
  actionTarget = ref<SuccessPlan | null>(null),
  actionKind = ref(''),
  actionState = ref(''),
  reason = ref(''),
  confirmed = ref(false),
  outcome = ref('');

const nextStates = computed(() =>
  selected.value
    ? (
        {
          PLANNED: ['IN_PROGRESS', 'AT_RISK', 'CANCELLED'],
          IN_PROGRESS: ['AT_RISK', 'WON', 'LOST', 'CANCELLED'],
          AT_RISK: ['IN_PROGRESS', 'WON', 'LOST', 'CANCELLED'],
        } as Record<string, string[]>
      )[selected.value.status] || []
    : [],
);
async function action(kind: string, state = '') {
  if (!selected.value) return;
  actionTarget.value = { ...selected.value };
  actionKind.value = kind;
  actionState.value = state;
  reason.value = '';
  confirmed.value = false;
  outcome.value = '';
  formError.value = '';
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
    await successApi.act(actionTarget.value.id, actionKind.value, {
      expectedVersion: actionTarget.value.version,
      confirmed: confirmed.value,
      reason: reason.value.trim(),
      ...(actionKind.value === 'state' ? { status: actionState.value } : {}),
      ...(actionState.value === 'WON' ? { outcomeContractId: outcome.value } : {}),
    });
    actionVisible.value = false;
    await open(actionTarget.value.id);
    await load();
  } catch (cause) {
    formError.value = toUserMessage(cause, '操作失败');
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
      title="客户成功与续约"
      description="记录客户经营依据、人工健康评估和续约增购计划，确认后联动任务、商机与实际合同。"
      ><template #actions
        ><t-button v-if="can('create')" @click="form()">新建客户成功计划</t-button></template
      ></AppPageHeader
    ><t-alert v-if="error" theme="error" :message="error" />
    <section v-if="summary" class="success-overview">
      <div class="success-scope-note" role="note">
        <span class="success-scope-note__icon" aria-hidden="true">i</span>
        <span class="success-scope-note__label">数据口径</span>
        <p>{{ summary.scopeNote }}</p>
      </div>
      <div v-if="summary.plannedAmounts.length || summary.byStatus.length" class="success-summary">
        <article v-for="amount in summary.plannedAmounts" :key="amount.currency">
          <small>未关闭计划金额</small
          ><strong>{{ formatCurrency(amount.amount, amount.currency) }}</strong
          ><span>{{ amount.count }} 个计划</span>
        </article>
        <article v-for="state in summary.byStatus" :key="state.status">
          <small>{{
            SUCCESS_LABELS[state.status] || displayEnum(state.status, '其他状态')
          }}</small><strong>{{ state.count }}</strong>
        </article>
      </div>
    </section>
    <t-card :bordered="false"
      ><div class="success-filter">
        <t-input
          v-model="q"
          placeholder="搜索客户成功计划"
          clearable
          @enter="
            page = 1;
            load();
          "
        /><t-select
          v-model="status"
          clearable
          :options="options(['PLANNED', 'IN_PROGRESS', 'AT_RISK', 'WON', 'LOST', 'CANCELLED'])"
          placeholder="全部计划状态"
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
            { colKey: 'name', title: '客户经营计划', minWidth: 220 },
            { colKey: 'kind', title: '类型', width: 110 },
            { colKey: 'status', title: '状态', width: 110 },
            { colKey: 'targetDate', title: '目标日期', width: 140 },
            { colKey: 'actions', title: '操作', width: 90 },
          ]"
          ><template #name="{ row }"
            ><t-link @click="open(row.id)">{{ row.name }}</t-link></template
          ><template #kind="{ row }">{{
            SUCCESS_LABELS[row.kind] || displayEnum(row.kind, '其他类型')
          }}</template
          ><template #status="{ row }">{{
            SUCCESS_LABELS[row.status] || displayEnum(row.status, '其他状态')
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
      :header="selected?.name || '计划详情'"
      size="min(820px,100vw)"
      :footer="false"
      :close-btn="true"
      ><template v-if="drawer && selected"
        ><SuccessLinkRepair
          :plan="selected"
          @changed="
            open(selected.id);
            load();
          "
        />
        <div class="success-actions">
          <t-tag variant="light">{{
            SUCCESS_LABELS[selected.status] || displayEnum(selected.status, '其他状态')
          }}</t-tag><t-button
            v-if="openPlan && can('update')"
            size="small"
            variant="outline"
            @click="form(selected)"
            >编辑计划与评估</t-button
          ><t-button
            v-for="state in can('update') ? nextStates : []"
            :key="state"
            size="small"
            variant="outline"
            @click="action('state', state)"
            >{{
              state === 'WON' ? '登记达成' : SUCCESS_LABELS[state] || displayEnum(state, '其他状态')
            }}</t-button
          >
        </div>
        <p>
          人工健康评估：{{
            SUCCESS_LABELS[selected.health] || displayEnum(selected.health, '待评估')
          }}
        </p>
        <p class="success-assessment">{{ selected.assessment }}</p>
        <p>
          目标日期 {{ selected.targetDate }} · 下次跟进
          {{ formatDisplayDateTime(selected.nextFollowUpAt) }}
        </p>
        <p>
          计划金额 {{ formatCurrency(selected.expectedAmount, selected.currency) }}（非实际收入）
        </p>
        <div class="success-actions">
          <t-button
            v-if="
              openPlan &&
              !selected.taskId &&
              can('execute') &&
              auth.hasPermission('crm:task:create')
            "
            @click="action('task')"
            >确认创建跟进任务</t-button
          ><t-button
            v-if="
              openPlan &&
              !selected.opportunityId &&
              selected.kind !== 'RETENTION' &&
              can('execute') &&
              auth.hasPermission('crm:opportunity:create')
            "
            @click="action('opportunity')"
            >确认创建续约商机</t-button
          ><t-button
            variant="text"
            @click="
              router.push({ path: '/crm/customers', query: { recordId: selected.customerId } })
            "
            >客户：{{ relationNames.customer || '查看客户' }}</t-button
          ><t-button
            v-if="selected.contractId"
            variant="text"
            @click="
              router.push({ path: '/finance/contracts', query: { recordId: selected.contractId } })
            "
            >原合同：{{ relationNames.contract || '查看合同' }}</t-button
          ><t-button
            v-if="selected.ticketId"
            variant="text"
            @click="
              router.push({ path: '/service/tickets', query: { recordId: selected.ticketId } })
            "
            >服务工单：{{ relationNames.ticket || '查看工单' }}</t-button
          ><t-button
            v-if="selected.taskId"
            variant="text"
            @click="router.push({ path: '/crm/tasks', query: { recordId: selected.taskId } })"
            >跟进任务：{{ relationNames.task || '查看任务' }}</t-button
          ><t-button
            v-if="selected.opportunityId"
            variant="text"
            @click="
              router.push({
                path: '/crm/opportunities',
                query: { recordId: selected.opportunityId },
              })
            "
            >商机：{{ relationNames.opportunity || '查看商机' }}</t-button
          ><t-button
            v-if="selected.outcomeContractId"
            variant="text"
            @click="
              router.push({
                path: '/finance/contracts',
                query: { recordId: selected.outcomeContractId },
              })
            "
            >达成合同：{{ relationNames.outcomeContract || '查看合同' }}</t-button
          >
        </div>
        <t-collapse
          ><t-collapse-panel value="documents" header="协同文档与服务报告"
            ><DocumentBindingsPanel
              v-if="drawer && selected?.id"
              :key="'success:' + selected.id"
              :show-local-documents="false"
              business-type="success"
              :business-id="selected.id"
              :can-manage="can('update')" /></t-collapse-panel
        ></t-collapse>
        <h3>跟进与审计记录</h3>
        <article v-for="record in history" :key="record.id" class="success-record">
          <small>{{ formatDisplayDateTime(record.createdAt) }}</small>
          <p>{{ record.metadata.reason }}</p>
          <p class="success-secondary">{{ record.metadata.assessment }}</p>
        </article></template
      ></t-drawer
    >
    <FormDialog
      v-model:visible="formVisible"
      :title="editing ? '编辑客户成功计划' : '新建客户成功计划'"
      :busy="saving"
      @confirm="save"
      ><t-alert v-if="formError" theme="error" :message="formError" /><t-form label-align="top"
        ><t-form-item label="关联服务工单（可选）"
          ><RemoteRecordSelect
            v-model="draft.ticketId"
            :scope-key="draft.customerId + draft.contractId"
            :load-page="ticketOptions"
            placeholder="搜索当前客户与合同的授权工单" /></t-form-item
        ><t-form-item label="计划名称"
          ><t-input v-model="draft.name" :maxlength="191" /></t-form-item
        ><t-form-item label="客户"
          ><RemoteRecordSelect
            v-model="draft.customerId"
            scope-key="success-customers"
            :load-page="customerOptions"
            :disabled="!!editing"
            @update:model-value="
              draft.contractId = '';
              draft.ticketId = '';
            " /></t-form-item
        ><t-form-item label="原合同（可选）"
          ><RemoteRecordSelect
            v-model="draft.contractId"
            :scope-key="draft.customerId"
            :load-page="contractOptions"
            @update:model-value="draft.ticketId = ''" /></t-form-item
        ><t-form-item label="计划类型"
          ><t-select
            v-model="draft.kind"
            :options="options(['RENEWAL', 'UPSELL', 'RETENTION'])" /></t-form-item
        ><t-form-item label="人工健康评估"
          ><t-select
            v-model="draft.health"
            :options="options(['HEALTHY', 'WATCH', 'AT_RISK'])" /></t-form-item
        ><t-form-item label="评估与跟进依据"
          ><t-textarea v-model="draft.assessment" :maxlength="5000" /></t-form-item
        ><t-form-item label="目标日期"
          ><t-date-picker v-model="draft.targetDate" allow-input /></t-form-item
        ><t-form-item label="下次跟进"
          ><t-date-picker
            v-model="draft.nextFollowUpAt"
            enable-time-picker
            allow-input /></t-form-item
        ><t-form-item label="计划金额"
          ><t-input v-model="draft.expectedAmount" placeholder="填写预计金额" /></t-form-item
        ><t-form-item label="币种"
          ><t-select
            v-model="draft.currency"
            :options="
              ['CNY', 'USD', 'EUR'].map((value) => ({ label: value, value }))
            " /></t-form-item
        ><t-form-item v-if="editing" label="修改原因"
          ><t-textarea v-model="draft.reason" :maxlength="2000" /></t-form-item></t-form
    ></FormDialog>
    <FormDialog
      v-model:visible="actionVisible"
      title="确认客户成功业务操作"
      :busy="saving"
      @confirm="confirmAction"
      ><t-alert v-if="formError" theme="error" :message="formError" /><t-alert
        theme="info"
        :message="
          actionKind === 'state'
            ? '达成计划须有真实签署的新合同；关联商机须已实际成交。'
            : '确认后按当前 CRM 权限创建正式任务或商机，不自动更改金额、审批或财务记录。'
        "
      /><t-form label-align="top"
        ><t-form-item v-if="actionState === 'WON'" label="实际签署的新合同"
          ><RemoteRecordSelect
            v-model="outcome"
            :scope-key="actionTarget?.id || ''"
            :load-page="outcomeOptions" /></t-form-item
        ><t-form-item label="操作原因与依据"
          ><t-textarea v-model="reason" :maxlength="2000" /></t-form-item
        ><t-checkbox v-model="confirmed">我已核对业务事实，确认执行本次操作</t-checkbox></t-form
      ></FormDialog
    >
  </div>
</template>
<style scoped>
.success-overview {
  display: grid;
  gap: 12px;
  margin: 0 0 12px;
}

.success-scope-note {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border: 1px solid rgba(23, 105, 224, 0.12);
  border-left: 3px solid var(--td-brand-color);
  border-radius: 9px;
  background: linear-gradient(90deg, rgba(23, 105, 224, 0.065), rgba(23, 140, 230, 0.025));
}

.success-scope-note__icon {
  display: inline-flex;
  width: 18px;
  height: 18px;
  flex: 0 0 18px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  color: #fff;
  background: var(--td-brand-color);
  font-size: 12px;
  font-weight: 700;
  font-family: Georgia, serif;
}

.success-scope-note__label {
  flex: 0 0 auto;
  color: var(--td-text-color-primary);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}

.success-scope-note p {
  min-width: 0;
  margin: 0;
  color: var(--td-text-color-secondary);
  font-size: 12px;
  line-height: 1.65;
}

.success-filter {
  display: grid;
  grid-template-columns: minmax(180px, 1fr) 180px auto;
  gap: 12px;
  margin-bottom: 20px;
}
.success-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 32px;
}
.success-summary article {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.success-summary strong {
  font-size: var(--crm-font-title);
}
.success-secondary {
  font-size: var(--crm-font-caption);
  line-height: 1.8;
  color: var(--td-text-color-secondary);
}
.success-actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  margin: 16px 0;
}
.success-assessment {
  white-space: pre-wrap;
  line-height: 1.8;
  overflow-wrap: anywhere;
}
.success-record {
  padding: 16px 0;
  border-bottom: 1px solid var(--td-component-border);
}
@media (max-width: 600px) {
  .success-scope-note {
    align-items: flex-start;
    flex-wrap: wrap;
    gap: 8px;
    padding: 10px 12px;
  }
  .success-scope-note p {
    flex-basis: 100%;
    margin-left: 26px;
  }
  .success-filter {
    grid-template-columns: minmax(0, 1fr);
  }
  .success-summary {
    gap: 20px;
  }
}

.success-summary {
  gap: 16px;
}
.success-summary article {
  flex: 1 1 160px;
  padding: 18px;
  background: var(--crm-neutral-soft);
  border: 1px solid var(--td-border-level-1-color);
  border-radius: var(--crm-radius-control);
}
.success-summary strong {
  color: var(--td-brand-color);
  font-variant-numeric: tabular-nums;
}
.success-record {
  padding: 16px;
  margin: 12px 0;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: var(--crm-radius-control);
}
</style>
