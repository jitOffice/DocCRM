<script setup lang="ts">
import { toUserMessage } from '@/utils/user-message';
import { computed, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import ContractAmendmentsPanel from '@/components/crm/ContractAmendmentsPanel.vue';
import SubmitApprovalDialog from '@/components/crm/SubmitApprovalDialog.vue';
import ApprovalStatusTag from '@/components/crm/ApprovalStatusTag.vue';
const router = useRouter(),
  approvalVisible = ref(false);
const route = useRoute();
import {
  DialogPlugin,
  MessagePlugin,
  type FormInstanceFunctions,
  type FormRules,
} from 'tdesign-vue-next';
import {
  CRM_LABELS,
  type FinanceResource,
  type FinanceRecord,
  type QuoteLine,
  type ContentRevision,
  type CrmResource,
} from '@doccrm/shared';
import { financeApi, financePaths } from '@/services/finance';
import { crmApi } from '@/services/crm';
import { deliveryApi, type DeliveryProject } from '@/services/delivery';
import { ticketsApi, TICKET_LABELS, type Ticket } from '@/services/tickets';
import { successApi, SUCCESS_LABELS, type SuccessPlan } from '@/services/customer-success';
import RemoteRecordSelect from '@/components/crm/RemoteRecordSelect.vue';
import { useAuthStore } from '@/stores/auth';
import { formatCurrency } from '@/utils/money';
import {
  displayCurrency,
  displayEnum,
  formatDisplayDateTime,
  humanizeDisplayText,
} from '@/utils/display';
import PageToolbar from '@/components/crm/PageToolbar.vue';
import SearchInput from '@/components/crm/SearchInput.vue';
import DataTable from '@/components/crm/DataTable.vue';
import StatusTag from '@/components/crm/StatusTag.vue';
import FormDialog from '@/components/crm/FormDialog.vue';
import DetailDrawer from '@/components/crm/DetailDrawer.vue';
import BusinessDetailHeader from '@/components/crm/BusinessDetailHeader.vue';
import BusinessShareDialog from '@/components/crm/BusinessShareDialog.vue';
import ErrorState from '@/components/crm/ErrorState.vue';
import EmptyState from '@/components/crm/EmptyState.vue';
import DocumentBindingsPanel from '@/components/crm/DocumentBindingsPanel.vue';
import Timeline from '@/components/crm/Timeline.vue';
const props = defineProps<{ resource: FinanceResource }>(),
  auth = useAuthStore();
const titles = { quote: '报价', contract: '合同', payment: '付款计划' };
const title = computed(() => titles[props.resource]),
  can = (action: string) => auth.hasPermission('crm:' + props.resource + ':' + action);
const rows = ref<FinanceRecord[]>([]),
  loading = ref(false),
  error = ref(''),
  search = ref(''),
  status = ref('');
const pagination = reactive({ current: 1, pageSize: 20, total: 0 });
const selected = ref<string[]>([]);
const sortBy = ref('createdAt'),
  order = ref('DESC'),
  history = ref<Array<{ id: string; title: string; time: string; description: string }>>([]);
const stateOptions = computed(() =>
  ({
    quote: ['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED'],
    contract: ['DRAFT', 'SIGNED', 'COMPLETED', 'VOID'],
    payment: ['PENDING', 'PARTIAL', 'PAID', 'CANCELLED'],
  })[props.resource].map((value) => ({ value, label: CRM_LABELS[value] })),
);
const columns = computed(() => [
  ...(props.resource !== 'payment' && can('delete')
    ? [{ colKey: 'row-select', type: 'multiple', width: 42 }]
    : []),
  {
    colKey: 'name',
    title: title.value + '名称',
    minWidth: props.resource === 'payment' ? 190 : 220,
  },
  {
    colKey: 'code',
    title: props.resource === 'payment' ? '应收日期' : '编号 / 内容版本',
    width: props.resource === 'payment' ? 120 : 180,
    ellipsis: true,
  },
  {
    colKey: 'amount',
    title: props.resource === 'payment' ? '应收金额' : '含税金额',
    width: props.resource === 'payment' ? 140 : 170,
  },
  ...(props.resource === 'payment'
    ? [
        { colKey: 'receivedAmount', title: '已收金额', width: 120 },
        { colKey: 'remainingAmount', title: '未收金额', width: 120 },
      ]
    : []),
  { colKey: 'status', title: '状态', width: props.resource === 'payment' ? 115 : 150 },
  {
    colKey: 'actions',
    title: '操作',
    width: props.resource === 'payment' ? 110 : 220,
    fixed: 'right',
  },
]);
function archiveSelected() {
  if (props.resource === 'payment') return;
  const kind = props.resource;
  const ids = [...selected.value];
  const d = DialogPlugin.confirm({
    header: '归档所选草稿',
    body: '确认归档 ' + ids.length + ' 条记录？仅草稿允许归档，已关联的正式记录会保留。',
    confirmBtn: '确认归档',
    onConfirm: async () => {
      let done = 0;
      for (const id of ids) {
        try {
          await financeApi.archive(kind, id);
          done++;
        } catch {
          /* API reports the specific denial; retain failed records. */
        }
      }
      d.destroy();
      await load();
      await MessagePlugin.info('已归档 ' + done + ' 条，保留 ' + (ids.length - done) + ' 条');
    },
  });
}
function removeDraft(row: FinanceRecord) {
  const kind = props.resource;
  if (kind === 'payment' || row.status !== 'DRAFT' || row.approvalStatus === 'PENDING') return;
  const d = DialogPlugin.confirm({
    header: '确认删除' + title.value,
    body:
      '确定删除' +
      title.value +
      '“' +
      row.name +
      '”吗？删除后将从当前列表移除，系统仍保留操作审计记录。仅未进入审批且未被其他业务记录引用的草稿可以删除。',
    confirmBtn: '确认删除',
    onConfirm: async () => {
      try {
        await financeApi.archive(kind, row.id);
        d.destroy();
        if (rows.value.length === 1 && pagination.current > 1) pagination.current -= 1;
        await load();
        await MessagePlugin.success(title.value + '已删除');
      } catch (e) {
        await MessagePlugin.error(toUserMessage(e, '删除失败，请稍后重试'));
      }
    },
  });
}
async function load() {
  loading.value = true;
  error.value = '';
  try {
    const data = await financeApi.list(props.resource, {
      q: search.value || undefined,
      status: status.value || undefined,
      page: pagination.current,
      pageSize: pagination.pageSize,
      sortBy: sortBy.value,
      order: order.value,
    });
    rows.value = data.items;
    selected.value = [];
    pagination.total = data.total;
  } catch (e) {
    error.value = toUserMessage(e, '加载失败');
  } finally {
    loading.value = false;
  }
}
function filter() {
  pagination.current = 1;
  void load();
}
const editing = ref<FinanceRecord | null>(null),
  formVisible = ref(false),
  saving = ref(false),
  formError = ref(''),
  form = ref<FormInstanceFunctions>();
const draft = reactive<Record<string, string>>({}),
  items = ref<QuoteLine[]>([]),
  totals = ref<{ netAmount: string; taxAmount: string; totalAmount: string } | null>(null);
const relationLabels = reactive<Record<string, string>>({});
const detailNames = reactive<Record<string, string>>({});
const fieldLabel: Record<string, string> = {
  name: '名称',
  amount: '金额',
  totalAmount: '含税金额',
  validUntil: '有效期',
  signDate: '签署日期',
  archiveReference: '原件档案编号',
  effectiveDate: '生效日期',
  expiryDate: '到期日期',
  dueDate: '应收日期',
  receivedAmount: '已收金额',
  remainingAmount: '未收金额',
};
type Field = {
  key: string;
  label: string;
  type?: 'date' | 'select' | 'text';
  relation?: string;
  required?: boolean;
};
const fields = computed<Field[]>(() => [
  { key: 'name', label: title.value + '名称', required: true },
  ...(props.resource === 'payment'
    ? [{ key: 'contractId', label: '已登记线下签署的合同', relation: 'contract', required: true }]
    : [
        { key: 'customerId', label: '客户', relation: 'customer', required: true },
        { key: 'opportunityId', label: '关联商机', relation: 'opportunity' },
      ]),
  ...(props.resource === 'quote'
    ? [{ key: 'validUntil', label: '报价有效期', type: 'date' as const, required: true }]
    : props.resource === 'contract'
      ? [
          { key: 'quoteId', label: '报价内容版本（可选）', relation: 'quote' },
          { key: 'amount', label: '合同金额', required: true },
          { key: 'signDate', label: '签署日期', type: 'date' as const },
          { key: 'effectiveDate', label: '生效日期', type: 'date' as const },
          { key: 'expiryDate', label: '到期日期', type: 'date' as const },
          { key: 'archiveReference', label: '原件档案编号' },
        ]
      : [
          { key: 'amount', label: '本期应收金额', required: true },
          { key: 'dueDate', label: '应收日期', type: 'date' as const, required: true },
        ]),
  ...(props.resource === 'payment'
    ? []
    : [{ key: 'currency', label: '币种', type: 'select' as const, required: true }]),
  { key: 'ownerId', label: '负责人', relation: 'owner', required: true },
]);
const rules = computed<FormRules>(() =>
  Object.fromEntries(
    fields.value
      .filter((f) => f.required)
      .map((f) => [f.key, [{ required: true, message: '请填写' + f.label, type: 'error' }]]),
  ),
);
async function ownerOptions(q: string, currentPage: number) {
  const data = await crmApi.owners(
    props.resource,
    editing.value ? 'update' : 'create',
    q,
    currentPage,
    20,
    editing.value?.id,
  );
  return {
    items: data.items.map((person) => ({ label: person.name, value: person.id })),
    total: data.total,
  };
}
async function relationOptions(field: Field, q: string, currentPage: number) {
  const kind = field.relation;
  if (!kind || kind === 'owner' || !auth.hasPermission('crm:' + kind + ':read'))
    return { items: [], total: 0 };
  if (kind === 'quote' || kind === 'contract') {
    const data = await financeApi.list(kind as FinanceResource, {
      q: q || undefined,
      page: currentPage,
      pageSize: 20,
      ...(kind === 'contract'
        ? { status: 'SIGNED' }
        : { customerId: draft.customerId || undefined }),
    });
    return {
      items: data.items.map((record) => ({
        label: record.name + (kind === 'quote' ? ' · V' + record.version : ''),
        value: record.id,
      })),
      total: data.total,
    };
  }
  const data = await crmApi.list(kind as CrmResource, {
    q: q || undefined,
    page: currentPage,
    pageSize: 20,
    ...(kind === 'opportunity' ? { customerId: draft.customerId || undefined } : {}),
  });
  return {
    items: data.items.map((record) => ({ label: record.name, value: record.id })),
    total: data.total,
  };
}
async function loadRelationLabels(row: FinanceRecord | null) {
  Object.keys(relationLabels).forEach((key) => delete relationLabels[key]);
  if (!row) return;
  await Promise.all(
    fields.value
      .filter((field) => field.relation && field.relation !== 'owner' && draft[field.key])
      .map(async (field) => {
        try {
          if (field.relation === 'quote') {
            const quote = await financeApi.get('quote', draft[field.key]);
            relationLabels[field.key] = quote.name + ' · V' + quote.version;
          } else if (field.relation === 'contract') {
            const contract = await financeApi.get('contract', draft[field.key]);
            relationLabels[field.key] = contract.name;
          } else {
            const record = await crmApi.get(field.relation as CrmResource, draft[field.key]);
            relationLabels[field.key] = record.name;
          }
        } catch {
          relationLabels[field.key] = '关联资料当前不可查看';
        }
      }),
  );
}
async function edit(row: FinanceRecord | null) {
  editing.value = row;
  Object.keys(draft).forEach((k) => delete draft[k]);
  for (const f of fields.value) draft[f.key] = String(row?.[f.key as keyof FinanceRecord] ?? '');
  draft.currency = row?.currency || 'CNY';
  draft.ownerId = row?.ownerId || auth.user?.id || '';
  items.value = row?.items?.map(({ name, quantity, unitPrice, discountRate, taxRate }) => ({
    name,
    quantity,
    unitPrice,
    discountRate,
    taxRate,
  })) || [{ name: '', quantity: '1', unitPrice: '', discountRate: '0', taxRate: '0' }];
  totals.value = null;
  formError.value = '';
  await loadRelationLabels(row);
  relationLabels.ownerId =
    (row as (FinanceRecord & { ownerName?: string }) | null)?.ownerName ||
    (row?.ownerId === auth.user?.id ? auth.user?.displayName || '本人' : '当前负责人');
  formVisible.value = true;
}
function financeValue(key: string, value: unknown, currency?: string): string {
  if (value === null || value === undefined || value === '') return '—';
  const raw = String(value);
  if (key === 'currency') return displayCurrency(raw);
  if (
    [
      'amount',
      'totalAmount',
      'netAmount',
      'taxAmount',
      'receivedAmount',
      'remainingAmount',
      'unitPrice',
    ].includes(key)
  )
    return formatCurrency(raw, currency);
  if (/(?:At|Date)$/.test(key)) return formatDisplayDateTime(raw);
  if (['status', 'approvalStatus', 'riskLevel', 'priority'].includes(key))
    return displayEnum(raw, '待确认');
  return humanizeDisplayText(raw);
}
async function onChoice(key: string, value = String(draft[key] || '')) {
  if (key === 'customerId') {
    draft.opportunityId = '';
    draft.quoteId = '';
    delete relationLabels.opportunityId;
    delete relationLabels.quoteId;
  }
  if (key === 'quoteId' && value) {
    try {
      const quote = await financeApi.get('quote', value);
      relationLabels.quoteId = quote.name + ' · V' + quote.version;
      draft.amount = quote.totalAmount || '';
      draft.currency = quote.currency || 'CNY';
    } catch (e) {
      formError.value = toUserMessage(e, '读取报价内容失败');
    }
  }
}
async function calculate() {
  try {
    totals.value = await financeApi.calculate(items.value);
    formError.value = '';
  } catch (e) {
    formError.value = toUserMessage(e, '计算失败');
  }
}
async function save() {
  if ((await form.value?.validate()) !== true) return;
  saving.value = true;
  formError.value = '';
  try {
    const body: Record<string, unknown> = Object.fromEntries(
      fields.value.filter((f) => draft[f.key] !== '').map((f) => [f.key, draft[f.key]]),
    );
    if (props.resource === 'quote') body.items = items.value;
    if (editing.value) {
      body.expectedVersion = editing.value.version;
      for (const f of fields.value) if (!f.required && draft[f.key] === '') body[f.key] = null;
    }
    await financeApi.save(props.resource, body, editing.value?.id);
    formVisible.value = false;
    await MessagePlugin.success(editing.value ? '已保存新内容版本' : '已保存');
    await load();
  } catch (e) {
    formError.value = toUserMessage(e, '保存失败');
  } finally {
    saving.value = false;
  }
}
const detail = ref<FinanceRecord | null>(null),
  drawer = ref(false),
  detailBusy = ref(false),
  revisions = ref<ContentRevision[]>([]),
  receipts = ref<FinanceRecord[]>([]),
  relatedDeliveries = ref<DeliveryProject[]>([]),
  relatedTickets = ref<Ticket[]>([]),
  relatedSuccessPlans = ref<SuccessPlan[]>([]),
  relatedQuoteContracts = ref<FinanceRecord[]>([]),
  tab = ref('base'),
  shareVisible = ref(false);
let detailRequest = 0;
async function show(row: FinanceRecord) {
  const request = ++detailRequest;
  detail.value = row;
  drawer.value = true;
  detailBusy.value = true;
  tab.value = props.resource === 'contract' ? 'documents' : 'base';
  error.value = '';
  history.value = [];
  revisions.value = [];
  receipts.value = [];
  relatedDeliveries.value = [];
  relatedTickets.value = [];
  relatedSuccessPlans.value = [];
  relatedQuoteContracts.value = [];
  Object.keys(detailNames).forEach((k) => delete detailNames[k]);
  try {
    const current = await financeApi.get(props.resource, row.id);
    if (request !== detailRequest) return;
    detail.value = current;
    const relationNames = await Promise.all(
      (
        [
          ['customerId', 'customer'],
          ['opportunityId', 'opportunity'],
          ['quoteId', 'quote'],
          ['contractId', 'contract'],
        ] as const
      ).map(async ([key, kind]) => {
        const id = current[key];
        if (!id || !auth.hasPermission('crm:' + kind + ':read'))
          return [key, '关联资料当前不可查看'] as const;
        try {
          const related =
            kind === 'quote' || kind === 'contract'
              ? await financeApi.get(kind, id)
              : await crmApi.get(kind, id);
          return [key, related.name] as const;
        } catch {
          return [key, '关联资料当前不可查看'] as const;
        }
      }),
    );
    if (request !== detailRequest) return;
    for (const [key, name] of relationNames) detailNames[key] = name;
    detailNames.ownerId =
      (current as (FinanceRecord & { ownerName?: string }) | null)?.ownerName ||
      (current.ownerId === auth.user?.id ? auth.user?.displayName || '本人' : '记录负责人');
    const [events, versionRows, receiptRows, deliveries, tickets, successPlans, quoteContracts] =
      await Promise.allSettled([
        financeApi.history(props.resource, row.id),
        props.resource === 'payment'
          ? Promise.resolve({ items: [] as ContentRevision[] })
          : financeApi.versions(props.resource, row.id),
        props.resource === 'payment'
          ? financeApi.receipts(row.id)
          : Promise.resolve({ items: [] as FinanceRecord[] }),
        props.resource === 'contract' && auth.hasPermission('ops:delivery:read')
          ? deliveryApi.list({ contractId: row.id, page: 1, pageSize: 20 })
          : Promise.resolve({ items: [] as DeliveryProject[] }),
        props.resource === 'contract' && auth.hasPermission('ops:ticket:read')
          ? ticketsApi.list({ contractId: row.id, page: 1, pageSize: 20 })
          : Promise.resolve({ items: [] as Ticket[] }),
        props.resource === 'contract' && auth.hasPermission('ops:success:read')
          ? Promise.all([
              successApi.list({ contractId: row.id, page: 1, pageSize: 20 }),
              successApi.list({ outcomeContractId: row.id, page: 1, pageSize: 20 }),
            ]).then(([original, outcome]) => ({
              items: [
                ...new Map(
                  [...original.items, ...outcome.items].map((plan) => [plan.id, plan]),
                ).values(),
              ],
            }))
          : Promise.resolve({ items: [] as SuccessPlan[] }),
        props.resource === 'quote' && auth.hasPermission('crm:contract:read')
          ? financeApi.list('contract', { quoteId: row.id, page: 1, pageSize: 20 })
          : Promise.resolve({ items: [] as FinanceRecord[] }),
      ]);
    if (request !== detailRequest) return;
    if (events.status === 'fulfilled')
      history.value = events.value.items.map((r) => ({
        id: r.id,
        title: r.summary,
        time: r.createdAt,
        description: '已记录本次业务变更',
      }));
    if (versionRows.status === 'fulfilled') revisions.value = versionRows.value.items;
    if (receiptRows.status === 'fulfilled') receipts.value = receiptRows.value.items;
    if (deliveries.status === 'fulfilled') relatedDeliveries.value = deliveries.value.items;
    if (tickets.status === 'fulfilled') relatedTickets.value = tickets.value.items;
    if (successPlans.status === 'fulfilled') relatedSuccessPlans.value = successPlans.value.items;
    if (quoteContracts.status === 'fulfilled')
      relatedQuoteContracts.value = quoteContracts.value.items;
    const failed = [
      events,
      versionRows,
      receiptRows,
      deliveries,
      tickets,
      successPlans,
      quoteContracts,
    ].find((result) => result.status === 'rejected');
    if (failed?.status === 'rejected')
      error.value = toUserMessage(failed.reason, '部分关联记录暂时无法加载');
  } catch (e) {
    if (request === detailRequest) error.value = toUserMessage(e, '加载详情失败');
  } finally {
    if (request === detailRequest) detailBusy.value = false;
  }
}
const nextStates = computed(() => {
  if (!detail.value || !can('update')) return [];
  const state = detail.value.status || '';
  return props.resource === 'quote'
    ? { DRAFT: ['SENT'], SENT: ['ACCEPTED', 'REJECTED', 'EXPIRED'] }[state as 'DRAFT' | 'SENT'] ||
        []
    : props.resource === 'contract'
      ? { DRAFT: ['SIGNED', 'VOID'], SIGNED: ['COMPLETED', 'VOID'] }[state as 'DRAFT' | 'SIGNED'] ||
        []
      : [];
});
const actionVisible = ref(false),
  actionKind = ref(''),
  actionError = ref(''),
  actionReason = ref(''),
  confirmed = ref(false),
  actionBusy = ref(false),
  reverseId = ref('');
function action(kind: string, id = '') {
  actionKind.value = kind;
  reverseId.value = id;
  actionReason.value = '';
  confirmed.value = false;
  actionError.value = '';
  actionVisible.value = true;
}
async function perform() {
  if (!detail.value) return;
  actionBusy.value = true;
  try {
    if (actionKind.value === 'reverse')
      await financeApi.reverse(reverseId.value, actionReason.value);
    else if (actionKind.value === 'cancel')
      await financeApi.cancel(detail.value.id, actionReason.value);
    else if (actionKind.value === 'archive')
      await financeApi.archive(props.resource, detail.value.id);
    else
      await financeApi.status(props.resource, detail.value.id, {
        status: actionKind.value,
        ...(actionReason.value ? { reason: actionReason.value } : {}),
        ...(actionKind.value === 'SIGNED' ? { signedConfirmed: confirmed.value } : {}),
      });
    actionVisible.value = false;
    await MessagePlugin.success('操作已保存');
    await load();
    if (actionKind.value === 'archive') drawer.value = false;
    else await show(detail.value);
  } catch (e) {
    actionError.value = toUserMessage(e, '操作失败');
  } finally {
    actionBusy.value = false;
  }
}
const receiptVisible = ref(false),
  receiptError = ref(''),
  receiptBusy = ref(false),
  receiptDraft = reactive({
    amount: '',
    receivedAt: '',
    reference: '',
    note: '',
    idempotencyKey: '',
  });
const localNow = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');
};
function openReceipt() {
  Object.assign(receiptDraft, {
    amount: detail.value?.remainingAmount || '',
    receivedAt: localNow(),
    reference: '',
    note: '',
    idempotencyKey: crypto.randomUUID(),
  });
  receiptError.value = '';
  receiptVisible.value = true;
}
async function record() {
  if (!detail.value) return;
  receiptBusy.value = true;
  try {
    if (!receiptDraft.amount || !receiptDraft.receivedAt || !receiptDraft.reference.trim())
      throw new Error('请填写实收金额、实际回款时间和凭证编号');
    await financeApi.record({
      ...receiptDraft,
      planId: detail.value.id,
      receivedAt: new Date(receiptDraft.receivedAt.replace(' ', 'T')).toISOString(),
    });
    receiptVisible.value = false;
    await MessagePlugin.success('回款已登记并核销本期应收');
    await load();
    await show(detail.value);
  } catch (e) {
    receiptError.value = toUserMessage(e, '登记失败');
  } finally {
    receiptBusy.value = false;
  }
}
const dateTime = (s?: string | null) => formatDisplayDateTime(s);
watch(
  () => [props.resource, route.query.recordId],
  async () => {
    search.value = '';
    status.value = '';
    sortBy.value = 'createdAt';
    order.value = 'DESC';
    pagination.current = 1;
    drawer.value = false;
    formVisible.value = false;
    await load();
    if (typeof route.query.recordId === 'string') {
      try {
        await show(await financeApi.get(props.resource, route.query.recordId));
      } catch (e) {
        error.value = toUserMessage(e, '当前记录不可访问');
      }
    }
  },
  { immediate: true },
);
</script>
<template>
  <div class="doccrm-page crm-business">
    <div class="crm-eyebrow">经营管理 / {{ title }}</div>
    <AppPageHeader
      :title="title + '管理'"
      :description="
        resource === 'quote'
          ? '按明细计算税额与折扣，保留每次内容版本。'
          : resource === 'contract'
            ? '关联报价内容版本，登记线下签署与原件档案。'
            : '按合同建立应收计划，登记实际回款并核销，保留冲销记录。'
      "
      ><template #actions
        ><t-button variant="outline" :loading="loading" @click="load">刷新</t-button
        ><t-button v-if="can('create')" @click="edit(null)">新建{{ title }}</t-button></template
      ></AppPageHeader
    >
    <div class="crm-panel">
      <PageToolbar
        ><SearchInput
          v-model="search"
          :placeholder="'搜索' + title + '名称'"
          @search="filter"
        /><t-select
          v-model="status"
          clearable
          :options="stateOptions"
          placeholder="全部状态"
          @change="filter"
        /><t-select
          v-model="sortBy"
          :options="[
            { label: '按最近创建', value: 'createdAt' },
            { label: '按最近更新', value: 'updatedAt' },
            { label: '按名称', value: 'name' },
          ]"
          @change="filter"
        /><t-select
          v-model="order"
          :options="[
            { label: '倒序', value: 'DESC' },
            { label: '正序', value: 'ASC' },
          ]"
          @change="filter"
        /><template #actions
          ><span class="doccrm-text-secondary">共 {{ pagination.total }} 条</span
          ><t-button
            v-if="selected.length && resource !== 'payment' && can('delete')"
            theme="danger"
            variant="outline"
            @click="archiveSelected"
            >归档所选 {{ selected.length }} 条</t-button
          ></template
        ></PageToolbar
      >
      <ErrorState v-if="error" :message="error" @retry="load" /><DataTable
        v-else
        :data="rows"
        :columns="columns"
        :loading="loading"
        :selected-row-keys="selected"
        @select-change="(keys: string[]) => (selected = keys)"
        ><template #name="{ row }"
          ><t-link class="crm-record-link" @click="show(row)">{{ row.name }}</t-link></template
        ><template #code="{ row }">{{
          resource === 'payment'
            ? row.dueDate
            : (row.quoteCode || row.contractCode) + ' · V' + row.version
        }}</template
        ><template #amount="{ row }">{{
          formatCurrency(row.totalAmount ?? row.amount, row.currency)
        }}</template
        ><template #receivedAmount="{ row }">{{
          formatCurrency(row.receivedAmount, row.currency)
        }}</template
        ><template #remainingAmount="{ row }">{{
          formatCurrency(row.remainingAmount, row.currency)
        }}</template
        ><template #status="{ row }"
          ><StatusTag :status="row.displayStatus || row.status" /></template
        ><template #actions="{ row }"
          ><t-space
            ><t-link @click="show(row)">查看</t-link
            ><t-link
              v-if="
                can('update') && (resource === 'quote' || ['DRAFT', 'PENDING'].includes(row.status))
              "
              @click="edit(row)"
              >编辑</t-link
            ><t-link
              v-if="
                can('delete') &&
                resource !== 'payment' &&
                row.status === 'DRAFT' &&
                row.approvalStatus !== 'PENDING'
              "
              theme="danger"
              @click="removeDraft(row)"
              >删除</t-link
            ></t-space
          ></template
        ><template #empty
          ><EmptyState
            :title="'暂无' + title"
            description="在授权范围内创建或等待共享业务资料。" /></template
      ></DataTable>
      <t-pagination
        v-model="pagination.current"
        v-model:page-size="pagination.pageSize"
        :total="pagination.total"
        :page-size-options="[10, 20, 50, 100]"
        show-jumper
        @change="load"
      />
    </div>
    <FormDialog
      v-model:visible="formVisible"
      :title="(editing ? '编辑' : '新建') + title"
      :width="resource === 'quote' ? '960px' : '720px'"
      :busy="saving"
      @confirm="save"
    >
      <t-alert v-if="formError" theme="error" :message="formError" />
      <t-alert
        v-if="editing && resource !== 'payment'"
        theme="info"
        message="保存将生成新的内容版本，已关联合同和付款计划的历史内容版本保持可追溯。"
      />
      <t-form ref="form" :data="draft" :rules="rules" label-align="top" class="finance-form"
        ><div class="finance-form-grid">
          <t-form-item v-for="f in fields" :key="f.key" :label="f.label" :name="f.key"
            ><RemoteRecordSelect
              v-if="f.relation"
              v-model="draft[f.key]"
              :scope-key="
                f.relation === 'owner'
                  ? 'finance-owner:' + resource + ':' + (editing ? 'update' : 'create')
                  : f.relation +
                    ':' +
                    (['opportunity', 'quote'].includes(f.relation) ? draft.customerId : '')
              "
              :load-page="
                f.relation === 'owner'
                  ? ownerOptions
                  : (q: string, currentPage: number) => relationOptions(f, q, currentPage)
              "
              :selected-label="relationLabels[f.key]"
              :placeholder="'搜索' + f.label"
              @update:model-value="(value: string) => onChoice(f.key, value)" /><t-date-picker
              v-else-if="f.type === 'date'"
              v-model="draft[f.key]"
              allow-input
              value-type="YYYY-MM-DD"
              clearable /><t-select
              v-else-if="f.key === 'currency'"
              v-model="draft.currency"
              :options="['CNY', 'USD', 'EUR'].map((value) => ({ value, label: value }))"
              :disabled="!!draft.quoteId" /><t-input
              v-else
              v-model="draft[f.key]"
              :placeholder="'请输入' + f.label"
              :disabled="f.key === 'amount' && !!draft.quoteId"
          /></t-form-item></div
      ></t-form>
      <template v-if="resource === 'quote'"
        ><h3>报价明细</h3>
        <div class="finance-lines">
          <div class="finance-line finance-line-head">
            <span>项目</span><span>数量</span><span>单价</span><span>折扣 %</span><span>税率 %</span
            ><span />
          </div>
          <div v-for="(item, i) in items" :key="i" class="finance-line">
            <t-input v-model="item.name" placeholder="项目名称" /><t-input
              v-model="item.quantity"
              placeholder="数量"
            /><t-input v-model="item.unitPrice" placeholder="单价" /><t-input
              v-model="item.discountRate"
              placeholder="折扣 %"
            /><t-input v-model="item.taxRate" placeholder="税率 %" /><t-button
              variant="text"
              theme="danger"
              :disabled="items.length === 1"
              @click="
                items.splice(i, 1);
                totals = null;
              "
              >移除</t-button
            >
          </div>
        </div>
        <t-space class="finance-line-actions"
          ><t-button
            variant="outline"
            :disabled="items.length >= 100"
            @click="
              items.push({
                name: '',
                quantity: '1',
                unitPrice: '',
                discountRate: '0',
                taxRate: '0',
              });
              totals = null;
            "
            >添加明细</t-button
          ><t-button variant="outline" @click="calculate">计算金额</t-button
          ><span v-if="totals"
            >未税 {{ formatCurrency(totals.netAmount, draft.currency) }} · 税额
            {{ formatCurrency(totals.taxAmount, draft.currency) }} · 含税
            {{ formatCurrency(totals.totalAmount, draft.currency) }}</span
          ></t-space
        >
        <p class="doccrm-text-secondary">
          折扣为减免百分比；各行按分四舍五入后汇总。保存时重新计算最终金额。
        </p></template
      >
    </FormDialog>
    <SubmitApprovalDialog
      v-if="detail && resource !== 'payment'"
      v-model:visible="approvalVisible"
      :business-type="resource"
      :record="detail"
      @done="load"
    />
    <DetailDrawer v-model:visible="drawer" :title="detail?.name || title + '详情'"
      ><t-loading :loading="detailBusy"
        ><div v-if="detail" class="crm-detail">
          <BusinessDetailHeader
            :title="detail.name"
            :updated-at="formatDisplayDateTime(detail.updatedAt)"
          >
            <template
              v-if="resource !== 'payment' || detail.displayStatus || detail.status"
              #status
            >
              <ApprovalStatusTag
                v-if="resource !== 'payment'"
                :status="detail.approvalStatus || 'DRAFT'"
              />
              <StatusTag
                v-if="detail.displayStatus || detail.status"
                :status="detail.displayStatus || detail.status"
              />
            </template>
            <template #meta>
              <span v-if="resource !== 'payment'" class="crm-detail-header__version">
                版本 V{{ detail.version }}
              </span>
              <span v-if="detail.approvalReason" class="crm-detail-header__note">
                审批意见：{{ detail.approvalReason }}
              </span>
            </template>
            <t-button
              v-if="auth.hasPermission('graph:read')"
              size="small"
              variant="outline"
              @click="
                router.push({ path: '/graph', query: { kind: resource, recordId: detail.id } })
              "
              >关系图谱</t-button
            >
            <t-button
              v-if="
                resource !== 'payment' &&
                detail.status === 'DRAFT' &&
                !['PENDING', 'APPROVED'].includes(detail.approvalStatus || 'DRAFT') &&
                auth.hasPermission('approval:submit') &&
                can('update')
              "
              size="small"
              @click="approvalVisible = true"
              >发起审批</t-button
            >
            <t-button
              v-if="detail.approvalInstanceId && auth.hasPermission('approval:detail:read')"
              size="small"
              variant="text"
              @click="router.push('/approvals/detail/' + detail.approvalInstanceId)"
              >查看审批</t-button
            >
            <t-button
              v-if="resource !== 'payment' && can('share')"
              size="small"
              variant="outline"
              @click="shareVisible = true"
              >共享权限</t-button
            >
            <t-button
              v-if="
                resource === 'payment' &&
                can('record') &&
                !['PAID', 'CANCELLED'].includes(detail.status || '')
              "
              size="small"
              @click="openReceipt"
              >登记回款</t-button
            >
            <t-button
              v-for="next in nextStates"
              :key="next"
              size="small"
              variant="outline"
              @click="action(next)"
              >{{
                next === 'SIGNED'
                  ? '登记线下签署'
                  : next === 'COMPLETED'
                    ? '核对结清'
                    : CRM_LABELS[next]
              }}</t-button
            >
            <t-button
              v-if="resource === 'payment' && can('update') && detail.status === 'PENDING'"
              size="small"
              theme="danger"
              variant="outline"
              @click="action('cancel')"
              >取消计划</t-button
            >
            <t-button
              v-if="resource !== 'payment' && can('delete') && detail.status === 'DRAFT'"
              size="small"
              theme="danger"
              variant="text"
              @click="action('archive')"
              >归档草稿</t-button
            >
          </BusinessDetailHeader>
          <t-tabs v-model="tab"
            ><t-tab-panel value="base" label="基础信息"
              ><dl class="crm-detail-grid">
                <div>
                  <dt>金额</dt>
                  <dd>
                    {{ formatCurrency(detail.totalAmount ?? detail.amount, detail.currency) }}
                  </dd>
                </div>
                <div v-if="resource !== 'payment'">
                  <dt>内容版本</dt>
                  <dd>V{{ detail.version }}</dd>
                </div>
                <div v-if="detail.quoteRevisionId">
                  <dt>关联报价内容版本</dt>
                  <dd>创建合同时保存的报价版本</dd>
                </div>
                <div
                  v-for="f in fields.filter((f) => !['name', 'amount', 'currency'].includes(f.key))"
                  :key="f.key"
                >
                  <dt>{{ f.label }}</dt>
                  <dd>
                    {{
                      f.relation
                        ? detail[f.key as keyof FinanceRecord]
                          ? detailNames[f.key] || '关联资料当前不可查看'
                          : '—'
                        : financeValue(
                            f.key,
                            detail[f.key as keyof FinanceRecord],
                            detail.currency,
                          )
                    }}
                  </dd>
                </div>
                <div v-if="resource === 'payment'">
                  <dt>已收 / 未收</dt>
                  <dd>
                    {{ formatCurrency(detail.receivedAmount, detail.currency) }} /
                    {{ formatCurrency(detail.remainingAmount, detail.currency) }}
                  </dd>
                </div>
              </dl>
              <div v-for="(line, i) in detail.items || []" :key="i" class="crm-related">
                <strong>{{ line.name }}</strong><span
                  >{{ line.quantity }} ×
                  {{ formatCurrency(line.unitPrice, detail.currency) }}</span
                ><span>含税 {{ formatCurrency(line.totalAmount, detail.currency) }}</span>
              </div>
              <t-alert
                v-if="resource === 'contract'"
                theme="info"
                message="线下签署登记仅记录人工核对结果；电子签章、法务审批和 JitWord 正文尚未接入。"
            /></t-tab-panel>
            <t-tab-panel v-if="resource === 'contract'" value="related" label="交付与服务"
              ><section class="finance-related-section">
                <h3>关联交付项目</h3>
                <article
                  v-for="project in relatedDeliveries"
                  :key="project.id"
                  class="finance-version"
                >
                  <t-link
                    @click="router.push({ path: '/delivery', query: { recordId: project.id } })"
                    >{{ project.name }}</t-link
                  >
                  <p>{{ project.startDate }} 至 {{ project.dueDate }}</p>
                </article>
                <p v-if="!relatedDeliveries.length">暂无可查看的关联交付项目。</p>
              </section>
              <section class="finance-related-section">
                <h3>关联服务工单</h3>
                <article v-for="ticket in relatedTickets" :key="ticket.id" class="finance-version">
                  <t-link
                    @click="
                      router.push({ path: '/service/tickets', query: { recordId: ticket.id } })
                    "
                    >{{ ticket.name }}</t-link
                  >
                  <p>{{ ticket.customerName }} · {{ TICKET_LABELS[ticket.status] || '处理中' }}</p>
                </article>
                <p v-if="!relatedTickets.length">暂无可查看的关联服务工单。</p>
              </section>
              <section class="finance-related-section">
                <h3>客户成功计划</h3>
                <article v-for="plan in relatedSuccessPlans" :key="plan.id" class="finance-version">
                  <t-link
                    @click="
                      router.push({ path: '/customer-success', query: { recordId: plan.id } })
                    "
                    >{{ plan.name }}</t-link
                  >
                  <p>
                    {{ SUCCESS_LABELS[plan.status] || plan.status }} ·
                    {{ SUCCESS_LABELS[plan.health] || plan.health }}
                  </p>
                </article>
                <p v-if="!relatedSuccessPlans.length">暂无可查看的关联客户成功计划。</p>
              </section></t-tab-panel
            >
            <t-tab-panel v-if="resource === 'quote'" value="related-contracts" label="关联合同"
              ><article
                v-for="contract in relatedQuoteContracts"
                :key="contract.id"
                class="finance-version"
              >
                <t-link
                  @click="
                    router.push({ path: '/finance/contracts', query: { recordId: contract.id } })
                  "
                  >{{ contract.name }}</t-link
                >
                <p>
                  {{ formatCurrency(contract.amount, contract.currency) }} ·
                  {{ displayEnum(contract.status, '待确认') }}
                </p>
              </article>
              <EmptyState v-if="!relatedQuoteContracts.length" title="暂无可查看的关联合同"
            /></t-tab-panel>
            <t-tab-panel v-if="resource === 'contract'" value="documents" label="协同文档">
              <DocumentBindingsPanel
                v-if="drawer && resource === 'contract' && detail?.id && tab === 'documents'"
                :key="'contract:' + detail.id"
                business-type="contract"
                :business-id="detail.id"
                :can-manage="can('update')"
              />
            </t-tab-panel>
            <t-tab-panel v-if="resource === 'contract'" value="amendments" label="合同变更"
              ><ContractAmendmentsPanel :record="detail" @changed="show(detail)"
            /></t-tab-panel>
            <t-tab-panel v-if="resource !== 'payment'" value="versions" label="内容版本"
              ><div v-for="v in revisions" :key="v.id" class="finance-version">
                <strong>V{{ v.version }} · {{ dateTime(v.createdAt) }}</strong>
                <p>
                  {{ v.snapshot.name }} ·
                  {{
                    formatCurrency(
                      v.snapshot.totalAmount ?? v.snapshot.amount,
                      v.snapshot.currency,
                    )
                  }}
                </p>
                <details>
                  <summary>查看当时的内容</summary>
                  <dl class="crm-detail-grid">
                    <div
                      v-for="key in [
                        'name',
                        'amount',
                        'totalAmount',
                        'validUntil',
                        'signDate',
                        'archiveReference',
                      ]"
                      :key="key"
                    >
                      <dt>{{ fieldLabel[key] || '其他信息' }}</dt>
                      <dd>
                        {{
                          financeValue(
                            key,
                            v.snapshot[key as keyof FinanceRecord],
                            v.snapshot.currency,
                          )
                        }}
                      </dd>
                    </div>
                  </dl>
                  <div v-for="(line, i) in v.snapshot.items || []" :key="i">
                    {{ line.name }} · {{ line.quantity }} ×
                    {{ formatCurrency(line.unitPrice, v.snapshot.currency) }} · 含税
                    {{ formatCurrency(line.totalAmount, v.snapshot.currency) }}
                  </div>
                </details>
              </div></t-tab-panel
            >
            <t-tab-panel v-else value="receipts" label="回款与冲销"
              ><div v-for="r in receipts" :key="r.id" class="finance-receipt">
                <div>
                  <strong>{{ formatCurrency(r.amount, r.currency) }}</strong
                  ><StatusTag :status="r.reversedAt ? 'REVERSED' : 'RECEIVED'" />
                </div>
                <p>凭证 {{ r.reference }} · {{ dateTime(r.receivedAt) }}</p>
                <p v-if="r.reversedAt">
                  冲销：{{ r.reverseReason }} · {{ dateTime(r.reversedAt) }}
                </p>
                <t-button
                  v-else-if="can('reverse')"
                  size="small"
                  theme="danger"
                  variant="outline"
                  @click="action('reverse', r.id)"
                  >冲销回款</t-button
                >
              </div>
              <EmptyState v-if="!receipts.length" title="暂无回款"
            /></t-tab-panel>
            <t-tab-panel value="history" label="变更与审计"
              ><Timeline :items="history" /><EmptyState v-if="!history.length" title="暂无变更记录"
            /></t-tab-panel>
          </t-tabs></div></t-loading
    ></DetailDrawer>
    <BusinessShareDialog
      v-if="detail && resource !== 'payment'"
      v-model:visible="shareVisible"
      :resource="resource"
      :path="financePaths[resource]"
      :record-id="detail.id"
      :name="detail.name"
    />
    <FormDialog
      v-model:visible="actionVisible"
      :title="
        actionKind === 'SIGNED'
          ? '登记真实线下签署'
          : actionKind === 'reverse'
            ? '冲销回款'
            : actionKind === 'cancel'
              ? '取消付款计划'
              : actionKind === 'archive'
                ? '归档草稿'
                : '确认状态变更'
      "
      :busy="actionBusy"
      confirm-text="确认操作"
      @confirm="perform"
      ><t-alert v-if="actionError" theme="error" :message="actionError" /><t-alert
        v-if="actionKind === 'reverse'"
        theme="warning"
        message="冲销会恢复本期应收余额，原回款记录与原因永久保留。" />
      <p>当前记录：{{ detail?.name }}</p>
      <t-checkbox v-if="actionKind === 'SIGNED'" v-model="confirmed"
        >我已核对真实线下签署的合同及原件档案编号</t-checkbox
      >
      <p v-else-if="!['reverse', 'cancel', 'archive'].includes(actionKind)">
        变更为：{{ CRM_LABELS[actionKind] }}
      </p>
      <t-textarea
        v-if="['VOID', 'reverse', 'cancel'].includes(actionKind)"
        v-model="actionReason"
        placeholder="请填写操作原因（至少两个字）"
        :maxlength="500"
    /></FormDialog>
    <FormDialog
      v-model:visible="receiptVisible"
      title="登记回款并核销"
      :busy="receiptBusy"
      confirm-text="登记并核销"
      @confirm="record"
      ><t-alert
        theme="info"
        message="请核对实际到账凭证。此操作登记已到账资金，不发起银行转账。" /><t-alert
        v-if="receiptError"
        theme="error"
        :message="receiptError" /><t-form
        :data="receiptDraft"
        label-align="top"
        class="finance-form"
        ><t-form-item label="实收金额" name="amount"
          ><t-input v-model="receiptDraft.amount" placeholder="最多两位小数" /></t-form-item
        ><t-form-item label="实际回款时间" name="receivedAt"
          ><t-date-picker
            v-model="receiptDraft.receivedAt"
            enable-time-picker
            allow-input
            value-type="YYYY-MM-DD HH:mm:ss" /></t-form-item
        ><t-form-item label="回款凭证编号" name="reference"
          ><t-input
            v-model="receiptDraft.reference"
            placeholder="银行流水或经核实的凭证编号"
            :maxlength="100" /></t-form-item
        ><t-form-item label="备注" name="note"
          ><t-textarea v-model="receiptDraft.note" :maxlength="2000" /></t-form-item></t-form
    ></FormDialog>
  </div>
</template>
<style scoped>
.finance-form {
  margin-top: 20px;
}
.finance-form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  column-gap: 24px;
}
.finance-form-grid :deep(.t-form__item) {
  margin-bottom: 18px;
}
.finance-line {
  display: grid;
  grid-template-columns: minmax(160px, 2fr) repeat(4, minmax(95px, 1fr)) 60px;
  gap: 10px;
  margin-bottom: 10px;
}
.finance-line-head {
  font-size: var(--crm-font-caption);
  color: var(--td-text-color-secondary);
}
.finance-lines {
  overflow-x: auto;
}
.finance-line-actions {
  margin-top: 12px;
  align-items: center;
}
.finance-action-bar {
  margin: 16px 0;
}
.finance-version,
.finance-receipt {
  padding: 20px 0;
  border-bottom: 1px solid var(--td-border-level-2-color);
}
.finance-receipt > div {
  display: flex;
  gap: 16px;
  align-items: center;
}
.finance-version details {
  padding-top: 8px;
}
.finance-version summary {
  cursor: pointer;
  color: var(--td-brand-color);
}

.finance-version,
.finance-receipt {
  margin-top: 12px;
  padding: 18px;
  background: var(--crm-neutral-soft);
  border: 1px solid var(--td-border-level-1-color);
  border-radius: var(--crm-radius-control);
  font-variant-numeric: tabular-nums;
}
.finance-receipt strong,
.finance-version > strong {
  color: var(--td-brand-color);
}
.finance-action-bar {
  padding-bottom: 16px;
  border-bottom: 1px solid var(--td-border-level-1-color);
}
.finance-line {
  font-variant-numeric: tabular-nums;
}
.crm-detail-grid {
  font-variant-numeric: tabular-nums;
}
</style>
