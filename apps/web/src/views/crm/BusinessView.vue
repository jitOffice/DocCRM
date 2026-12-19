<script setup lang="ts">
import { toUserMessage } from '@/utils/user-message';
import CustomerLifecyclePanel from '@/components/crm/CustomerLifecyclePanel.vue';
import { formatCurrency } from '@/utils/money';
import { DECISION_ROLE_LABELS, displayEnum, formatDisplayDateTime } from '@/utils/display';
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  DialogPlugin,
  MessagePlugin,
  type FormInstanceFunctions,
  type FormRules,
} from 'tdesign-vue-next';
import { AddIcon, RefreshIcon } from 'tdesign-icons-vue-next';
import {
  CRM_LABELS,
  OPPORTUNITY_STAGES,
  type CrmResource,
  type CrmRecord,
  type FinanceRecord,
} from '@doccrm/shared';
import { crmApi } from '@/services/crm';
import type { OwnerTransferPreview } from '@/services/crm';
import { aiApi, type AiTaskSource } from '@/services/ai';
import { financeApi } from '@/services/finance';
import { ticketsApi, TICKET_LABELS, type Ticket } from '@/services/tickets';
import { deliveryApi, DELIVERY_LABELS, type DeliveryProject } from '@/services/delivery';
import { successApi, SUCCESS_LABELS, type SuccessPlan } from '@/services/customer-success';
import { ApiError } from '@/services/http';
import { retryTransientRequest } from '@/utils/retry-transient-request';
import { lifecycleApi } from '@/services/lifecycle';
import type { OpportunityBoard as OpportunityBoardData, LeadSourceStats } from '@doccrm/shared';
import OpportunityBoardView from '@/components/crm/OpportunityBoard.vue';
import LeadSourceSummary from '@/components/crm/LeadSourceSummary.vue';
const mode = ref<'list' | 'board'>('list');
const leadView = ref<'visible' | 'mine'>('visible');
const opportunityView = ref<'visible' | 'mine'>('visible');
const board = ref<OpportunityBoardData | null>(null),
  sourceStats = ref<LeadSourceStats | null>(null);
import { useAuthStore } from '@/stores/auth';
import { fields, titles, descriptions, statuses, type BusinessField } from './fields';
import PageToolbar from '@/components/crm/PageToolbar.vue';
import SearchInput from '@/components/crm/SearchInput.vue';
import StatusTag from '@/components/crm/StatusTag.vue';
import DataTable from '@/components/crm/DataTable.vue';
import FormDialog from '@/components/crm/FormDialog.vue';
import DetailDrawer from '@/components/crm/DetailDrawer.vue';
import BusinessDetailHeader from '@/components/crm/BusinessDetailHeader.vue';
import EmptyState from '@/components/crm/EmptyState.vue';
import DocumentBindingsPanel from '@/components/crm/DocumentBindingsPanel.vue';
import ErrorState from '@/components/crm/ErrorState.vue';
import Timeline from '@/components/crm/Timeline.vue';
import BusinessShareDialog from '@/components/crm/BusinessShareDialog.vue';
import RemoteRecordSelect from '@/components/crm/RemoteRecordSelect.vue';
const shareVisible = ref(false);
const releaseVisible = ref(false),
  releaseBusy = ref(false),
  releaseReason = ref('');
async function releaseToPool() {
  if (!detail.value || !['customer', 'lead'].includes(props.resource)) return;
  if (releaseReason.value.trim().length < 2) {
    MessagePlugin.warning('请填写移入公海的原因');
    return;
  }
  releaseBusy.value = true;
  try {
    await lifecycleApi.release(
      props.resource as 'customer' | 'lead',
      detail.value.id,
      detail.value.updatedAt,
      releaseReason.value.trim(),
    );
    releaseVisible.value = false;
    drawer.value = false;
    await load();
    MessagePlugin.success('已移入公海，业务资料访问权限已收回');
  } catch {
    /* HTTP feedback */
  } finally {
    releaseBusy.value = false;
  }
}

const ownerLabel = ref('');
const ownerNames = new Map<string, string>();
const props = defineProps<{ resource: CrmResource }>();
const auth = useAuthStore(),
  route = useRoute(),
  router = useRouter();
const title = computed(() => titles[props.resource]);
// The type and ID belong to the same detail snapshot, never to separate page state.
const detailResource = ref<CrmResource | null>(null);
const documentContext = computed(() => {
  const type = detailResource.value;
  const id = detail.value?.id;
  return drawer.value &&
    type === props.resource &&
    (type === 'lead' || type === 'customer' || type === 'opportunity') &&
    typeof id === 'string' &&
    id.trim()
    ? { type, id }
    : null;
});
const rows = ref<CrmRecord[]>([]),
  loading = ref(false),
  error = ref(''),
  search = ref(''),
  status = ref('');
const highlightedId = ref('');
function highlightedRowClass({ row }: { row: CrmRecord }) {
  return row.id === highlightedId.value ? 'crm-row-highlighted' : '';
}
const page = reactive({ current: 1, pageSize: 20, total: 0 });
const selected = ref<string[]>([]),
  sort = ref('createdAt'),
  order = ref('DESC');
const editing = ref<CrmRecord | null>(null),
  formVisible = ref(false),
  saving = ref(false),
  form = ref<FormInstanceFunctions>();
const draft = reactive<Record<string, string>>({});

// The application content pane has its own scroll container, so TDialog's
// default body scroll lock alone cannot prevent the page behind it from moving.
watch(
  formVisible,
  (visible) => {
    if (typeof document !== 'undefined') {
      document.body.classList.toggle('crm-business-dialog-open', visible);
    }
  },
  { flush: 'sync' },
);
onBeforeUnmount(() => {
  resetDetail();
  listGeneration++;
  listController?.abort();
  if (typeof document !== 'undefined') {
    document.body.classList.remove('crm-business-dialog-open');
  }
});
const relationLabels = reactive<Record<string, string>>({});
const drawer = ref(false),
  detail = ref<CrmRecord | null>(null),
  tab = ref('base'),
  detailBusy = ref(false);
type RelatedContact = {
  id: string | null;
  name: string;
  position?: string | null;
  phone?: string | null;
  email?: string | null;
  decisionRole?: string | null;
  isPrimary?: boolean;
  source?: 'contact' | 'lead-snapshot' | 'unavailable';
};
let detailGeneration = 0;
let listGeneration = 0;
let routeGeneration = 0;
let detailController: AbortController | undefined;
let listController: AbortController | undefined;
function resetDetail() {
  detailGeneration++;
  detailController?.abort();
  drawer.value = false;
  detail.value = null;
  detailResource.value = null;
  tab.value = 'base';
  detailBusy.value = false;
  aiSource.value = null;
  aiSourceLoading.value = false;
  aiSourceError.value = '';
  aiSourceVisible.value = false;
  feedbackVisible.value = false;
  feedbackBusy.value = false;
  feedbackError.value = '';
}
watch(
  drawer,
  (visible) => {
    if (!visible) resetDetail();
  },
  { flush: 'sync' },
);
const contactPage = ref(1),
  contactTotal = ref(0),
  contactLoading = ref(false);
const related = reactive<{
  contacts: RelatedContact[];
  tasks: CrmRecord[];
  activities: CrmRecord[];
  history: Array<{ id: string; title: string; time: string; description?: string }>;
  quotes: FinanceRecord[];
  contracts: FinanceRecord[];
  tickets: Ticket[];
  deliveries: DeliveryProject[];
  successPlans: SuccessPlan[];
  convertedCustomer: { id: string; name: string } | null;
  convertedOpportunity: { id: string; name: string } | null;
}>({
  contacts: [],
  tasks: [],
  activities: [],
  history: [],
  quotes: [],
  contracts: [],
  tickets: [],
  deliveries: [],
  successPlans: [],
  convertedCustomer: null,
  convertedOpportunity: null,
});
const aiSource = ref<AiTaskSource | null>(null);
const aiSourceLoading = ref(false);
const aiSourceError = ref('');
const aiSourceVisible = ref(false);
const feedbackVisible = ref(false);
const feedbackBusy = ref(false);
const feedbackError = ref('');
const feedback = reactive({
  type: 'CALL',
  occurredAt: '',
  result: '',
  customerFeedback: '',
  nextSteps: '',
  complete: false,
});
const action = ref<'stage' | 'convert' | null>(null),
  actionRow = ref<CrmRecord | null>(null),
  actionBusy = ref(false);
const stage = ref(''),
  reason = ref(''),
  existingCustomer = ref(''),
  createOpportunity = ref(true);
const can = (a: string) => auth.hasPermission('crm:' + props.resource + ':' + a);
const canAssignOwner = computed(
  () =>
    !(props.resource === 'activity' && editing.value) &&
    auth.hasPermission('crm:' + props.resource + ':assign'),
);
function recordOwnerName(record: CrmRecord | null): string {
  const name = (record as (CrmRecord & { ownerName?: string }) | null)?.ownerName;
  return name || '—';
}
const sharePath = computed(
  () =>
    ({
      customer: 'customers',
      contact: 'contacts',
      lead: 'leads',
      opportunity: 'opportunities',
      task: 'tasks',
      activity: 'activities',
    })[props.resource],
);
const formFields = computed(() => fields[props.resource]);
const rules = computed<FormRules>(() =>
  Object.fromEntries(
    formFields.value
      .filter((f) => f.required)
      .map((f) => [f.key, [{ required: true, message: '请填写' + f.label, type: 'error' }]]),
  ),
);
const columns = computed(() => [
  ...(can('delete') ? [{ colKey: 'row-select', type: 'multiple', width: 42 }] : []),
  { colKey: 'name', title: title.value + '名称', minWidth: 220 },
  { colKey: 'ownerName', title: '负责人', width: 130 },
  ...(['contact', 'opportunity'].includes(props.resource)
    ? [{ colKey: 'customerId', title: '关联客户', minWidth: 160 }]
    : []),
  ...(props.resource === 'lead'
    ? [{ colKey: 'companyName', title: '企业名称', minWidth: 180 }]
    : []),
  ...(props.resource === 'contact'
    ? [
        { colKey: 'position', title: '职务', width: 130 },
        { colKey: 'phone', title: '联系电话', width: 140 },
      ]
    : []),
  ...(['lead', 'opportunity'].includes(props.resource)
    ? [{ colKey: 'amount', title: props.resource === 'lead' ? '预计金额' : '商机金额', width: 150 }]
    : []),
  ...(props.resource === 'activity'
    ? [{ colKey: 'type', title: '方式', width: 100 }]
    : props.resource === 'contact'
      ? [{ colKey: 'isPrimary', title: '主要联系人', width: 120 }]
      : [
          {
            colKey: 'status',
            title: props.resource === 'opportunity' ? '销售阶段' : '状态',
            width: 130,
          },
        ]),
  {
    colKey:
      props.resource === 'task'
        ? 'dueAt'
        : props.resource === 'activity'
          ? 'occurredAt'
          : 'updatedAt',
    title:
      props.resource === 'task'
        ? '截止时间'
        : props.resource === 'activity'
          ? '沟通时间'
          : '最近更新',
    width: 175,
  },
  {
    colKey: 'actions',
    title: '操作',
    width: props.resource === 'lead' || props.resource === 'opportunity' ? 190 : 140,
    fixed: 'right',
  },
]);
const formatDate = (value?: string | null) => formatDisplayDateTime(value);
const label = (value: unknown) => {
  const raw = String(value ?? '');
  return CRM_LABELS[raw] || DECISION_ROLE_LABELS[raw] || displayEnum(raw, '其他选项');
};
function relationName(key: string, id: unknown): string {
  const field = formFields.value.find((f) => f.key === key);
  if (!id) return '—';
  const kind = field?.relation;
  if (!kind) return '关联资料';
  return relationLabels[kind + ':' + String(id)] || '关联资料当前不可查看';
}
async function resolveRelationLabel(kind: CrmResource, id: string) {
  const key = kind + ':' + id;
  if (relationLabels[key]) return relationLabels[key];
  if (!auth.hasPermission('crm:' + kind + ':read')) {
    relationLabels[key] = '关联资料当前不可查看';
    return relationLabels[key];
  }
  try {
    const record = await crmApi.get(kind, id);
    relationLabels[key] = record.name;
  } catch {
    relationLabels[key] = '关联资料当前不可查看';
  }
  return relationLabels[key];
}
async function hydrateRelationValues(record: object) {
  const values = record as Record<string, unknown>;
  const relations = formFields.value.filter(
    (field) => field.relation && typeof values[field.key] === 'string' && values[field.key],
  );
  await Promise.all(
    relations.map((field) => resolveRelationLabel(field.relation!, String(values[field.key]))),
  );
}
async function hydrateCustomerLabels(records: CrmRecord[]) {
  const ids = [
    ...new Set(records.map((record) => record.customerId).filter((id): id is string => !!id)),
  ];
  await Promise.all(ids.map((id) => resolveRelationLabel('customer', id)));
}
async function load() {
  const resource = props.resource;
  const request = ++listGeneration;
  listController?.abort();
  const controller = new AbortController();
  listController = controller;
  const config = { signal: controller.signal };
  const current = () => request === listGeneration && !controller.signal.aborted;
  loading.value = true;
  error.value = '';
  if (resource === 'lead') sourceStats.value = null;
  try {
    const params = {
      page: page.current,
      pageSize: page.pageSize,
      ownerId:
        (resource === 'lead' && leadView.value === 'mine') ||
        (resource === 'opportunity' && opportunityView.value === 'mine')
          ? auth.user?.id
          : undefined,
      q: search.value || undefined,
      [resource === 'opportunity' ? 'stage' : 'status']: status.value || undefined,
      sortBy: sort.value,
      order: order.value,
    };
    if (resource === 'opportunity' && mode.value === 'board') {
      const result = await crmApi.board(params, config);
      if (!current()) return false;
      board.value = result;
      void hydrateCustomerLabels(board.value.columns.flatMap((column) => column.items));
      page.total = board.value.columns.reduce((n, c) => n + c.count, 0);
      selected.value = [];
      return true;
    }
    const data = await retryTransientRequest(
      () => crmApi.list(resource, params, config),
      (cause) => cause instanceof ApiError && [0, 502, 503, 504].includes(cause.status),
    );
    if (!current()) return false;
    rows.value = data.items;
    if (['contact', 'opportunity'].includes(resource)) void hydrateCustomerLabels(data.items);
    page.total = data.total;
    selected.value = [];
    const totalPages = Math.max(1, Math.ceil(data.total / page.pageSize));
    if (page.current > totalPages) {
      page.current = totalPages;
      return load();
    }
    if (resource === 'lead') {
      const stats = await crmApi.sources(params, config);
      if (!current()) return false;
      sourceStats.value = stats;
    }
    return true;
  } catch (e) {
    if (current()) error.value = toUserMessage(e, '加载失败');
    return false;
  } finally {
    if (current()) loading.value = false;
  }
}
function setLeadView(value: 'visible' | 'mine') {
  leadView.value = value;
  applyFilter();
}
function setOpportunityView(value: 'visible' | 'mine') {
  opportunityView.value = value;
  applyFilter();
}
function setMode(value: 'list' | 'board') {
  mode.value = value;
  page.current = 1;
  selected.value = [];
  void load();
}
function moreStage(stage: string) {
  status.value = stage;
  setMode('list');
}
function applyFilter() {
  page.current = 1;
  void load();
}
async function relationOptions(field: BusinessField, q: string, currentPage: number) {
  const kind = field.relation;
  if (!kind || !auth.hasPermission('crm:' + kind + ':read')) return { items: [], total: 0 };
  const params: Record<string, unknown> = {
    q: q || undefined,
    page: currentPage,
    pageSize: 20,
  };
  // A contact selector must never offer contacts from another customer.
  if (kind === 'contact' && draft.customerId) params.customerId = draft.customerId;
  const data = await crmApi.list(kind, params);
  return {
    items: data.items.map((record) => ({ label: record.name, value: record.id })),
    total: data.total,
  };
}
async function existingCustomerOptions(q: string, currentPage: number) {
  const data = await crmApi.list('customer', {
    q: q || undefined,
    page: currentPage,
    pageSize: 20,
  });
  return {
    items: data.items.map((record) => ({ label: record.name, value: record.id })),
    total: data.total,
  };
}
async function onFieldChange(key: string, selectedCustomerId = draft.customerId) {
  if (key !== 'customerId') return;
  const contactField =
    props.resource === 'activity'
      ? 'contactId'
      : props.resource === 'opportunity'
        ? 'primaryContactId'
        : null;
  if (!contactField || !draft[contactField]) return;
  try {
    const contact = await crmApi.get('contact', draft[contactField]);
    if (contact.customerId !== selectedCustomerId) draft[contactField] = '';
  } catch {
    draft[contactField] = '';
  }
}
function fieldOptions(field: BusinessField) {
  const items = (field.options || []).map((value) => ({ value, label: label(value) }));
  // Keep a legacy free-text value visible when editing older contacts without
  // allowing users to create another non-standard decision-role value.
  if (
    field.key === 'decisionRole' &&
    draft.decisionRole &&
    !items.some((item) => item.value === draft.decisionRole)
  ) {
    return [
      ...items,
      {
        value: draft.decisionRole,
        label: displayEnum(draft.decisionRole, '其他历史角色'),
        disabled: true,
      },
    ];
  }
  return items;
}
function localDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (v: number) => String(v).padStart(2, '0');
  return (
    date.getFullYear() +
    '-' +
    pad(date.getMonth() + 1) +
    '-' +
    pad(date.getDate()) +
    ' ' +
    pad(date.getHours()) +
    ':' +
    pad(date.getMinutes()) +
    ':' +
    pad(date.getSeconds())
  );
}

async function ownerOptions(q: string, currentPage: number) {
  const data = await crmApi.owners(
    props.resource,
    editing.value ? 'update' : 'create',
    q,
    currentPage,
    20,
    editing.value?.id,
  );
  for (const person of data.items) ownerNames.set(person.id, person.name);
  return {
    items: data.items.map((person) => ({
      label: person.name + (person.departmentName ? ' · ' + person.departmentName : ''),
      value: person.id,
    })),
    total: data.total,
  };
}
function onOwnerChange(value: string) {
  draft.ownerId = value;
  const name = ownerNames.get(value);
  if (name) ownerLabel.value = name;
}
async function edit(row: CrmRecord | null) {
  editing.value = row;
  Object.keys(draft).forEach((k) => delete draft[k]);
  for (const f of formFields.value) {
    const v = row?.[f.key as keyof CrmRecord];
    draft[f.key] =
      v === null || v === undefined
        ? ''
        : f.type === 'datetime'
          ? localDateTime(String(v))
          : String(v);
  }
  if (!row) {
    Object.assign(draft, {
      status:
        props.resource === 'customer'
          ? 'PROSPECT'
          : props.resource === 'lead'
            ? 'NEW'
            : props.resource === 'task'
              ? 'TODO'
              : '',
      customerType: 'ENTERPRISE',
      currency: 'CNY',
      riskLevel: 'LOW',
      priority: 'MEDIUM',
      type: 'CALL',
      amount: '0.00',
      estimatedAmount: '0.00',
      occurredAt: localDateTime(new Date().toISOString()),
      isPrimary: 'false',
    });
    if (
      props.resource === 'activity' &&
      typeof route.query.parentId === 'string' &&
      typeof route.query.parent === 'string'
    )
      draft[route.query.parent + 'Id'] = route.query.parentId;
  }
  draft.ownerId = row?.ownerId || auth.user?.id || '';
  const rowOwnerName = (row as (CrmRecord & { ownerName?: string }) | null)?.ownerName;
  if (row?.ownerId && rowOwnerName) ownerNames.set(row.ownerId, rowOwnerName);
  ownerLabel.value =
    rowOwnerName ||
    (row?.ownerId
      ? (ownerNames.get(row.ownerId) ?? '当前负责人')
      : auth.user?.displayName || '本人');
  if (row?.ownerId) draft.ownerId = row.ownerId;
  else draft.ownerId = auth.user?.id || '';
  await hydrateRelationValues(draft);
  if (['activity', 'opportunity'].includes(props.resource))
    await onFieldChange('customerId', draft.customerId);
  formVisible.value = true;
  await nextTick();
  form.value?.clearValidate();
}
function confirmOwnerTransfer(
  name: string,
  preview: OwnerTransferPreview | null,
): Promise<boolean> {
  const labels: Record<string, string> = {
    customer: '客户',
    contact: '联系人',
    lead: '线索',
    opportunity: '商机',
    task: '任务',
    activity: '跟进记录',
  };
  const grants = preview?.authorizations ?? [];
  const authorizationNote = grants.length
    ? ' 系统将为新负责人补充以下关联业务的最小必要查看权限：' +
      grants
        .map(
          (grant) => (labels[grant.resourceCode] ?? grant.resourceCode) + '「' + grant.name + '」',
        )
        .join('、') +
      '。'
    : '';
  const body =
    '确认将该' +
    title.value +
    '转交给 ' +
    name +
    '？转交后，' +
    name +
    ' 将成为该' +
    title.value +
    '的新负责人。' +
    authorizationNote;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const dialog = DialogPlugin.confirm({
      header: '确认转交负责人',
      body,
      theme: 'warning',
      confirmBtn: '确认转交',
      cancelBtn: '取消',
      onConfirm: () => {
        finish(true);
        dialog.destroy();
      },
      onCancel: () => {
        finish(false);
        dialog.destroy();
      },
      onClose: () => finish(false),
    });
  });
}
async function save() {
  if ((await form.value?.validate()) !== true) return;
  const nextOwner = draft.ownerId;
  const ownerLabelForNext =
    ownerNames.get(nextOwner) ||
    (nextOwner === auth.user?.id ? auth.user?.displayName || '本人' : '新负责人');
  const ownerChanged = Boolean(
    editing.value && nextOwner && nextOwner !== (editing.value.ownerId || ''),
  );
  const assignedOnCreate = Boolean(!editing.value && nextOwner && nextOwner !== auth.user?.id);
  let preview: OwnerTransferPreview | null = null;
  let transferName = ownerLabelForNext;
  if (ownerChanged || assignedOnCreate) {
    if (editing.value) {
      try {
        preview = await crmApi.previewOwner(props.resource, editing.value.id, nextOwner);
        transferName = preview.ownerName || transferName;
      } catch {
        return;
      }
    }
    if (!(await confirmOwnerTransfer(transferName, preview))) return;
  }
  saving.value = true;
  try {
    const body: Record<string, unknown> = { ownerId: draft.ownerId };
    for (const f of formFields.value) {
      const v = draft[f.key];
      if (!v && !f.required) {
        if (editing.value && f.type !== 'select' && f.type !== 'money') body[f.key] = null;
        continue;
      }
      body[f.key] =
        f.type === 'boolean'
          ? v === 'true'
          : f.type === 'datetime'
            ? new Date(v.replace(' ', 'T')).toISOString()
            : v;
    }
    const saved = await crmApi.save(props.resource, body, editing.value?.id);
    MessagePlugin.success(
      ownerChanged || assignedOnCreate
        ? '已成功将该' + title.value + '转交给 ' + transferName
        : '保存成功',
    );
    formVisible.value = false;
    await load();
    if (drawer.value && detail.value?.id === saved.id) {
      try {
        const fresh = await crmApi.get(props.resource, saved.id);
        await showDetail(fresh, true);
      } catch {
        resetDetail();
      }
    }
  } catch {
    /* Shared HTTP client displays the error; keep the form open with user input. */
  } finally {
    saving.value = false;
  }
}
function remove(ids: string[]) {
  const dialog = DialogPlugin.confirm({
    header: '删除' + title.value,
    body: '确认删除选中的 ' + ids.length + ' 条记录？有关联业务的记录会被保护，历史审计继续保留。',
    theme: 'warning',
    confirmBtn: '确认删除',
    cancelBtn: '取消',
    onConfirm: async () => {
      let count = 0;
      try {
        for (const id of ids) {
          await crmApi.remove(props.resource, id);
          count++;
        }
        MessagePlugin.success('已删除 ' + count + ' 条记录');
      } catch {
        if (count) MessagePlugin.warning('已删除 ' + count + ' 条，其余记录未删除');
      } finally {
        dialog.destroy();
        await load();
      }
    },
    onCancel: () => dialog.destroy(),
  });
}
async function loadAiTaskSource(taskId: string) {
  aiSource.value = null;
  aiSourceError.value = '';
  if (!auth.hasPermission('ai:workspace:use')) return;
  const request = detailGeneration;
  aiSourceLoading.value = true;
  try {
    const result = await aiApi.taskSource(taskId);
    if (request === detailGeneration) aiSource.value = result;
  } catch (cause) {
    if (request === detailGeneration)
      aiSourceError.value = toUserMessage(cause, 'AI 来源暂时无法加载');
  } finally {
    if (request === detailGeneration) aiSourceLoading.value = false;
  }
}
function nowForPicker() {
  return formatDisplayDateTime(new Date());
}
function openFeedback() {
  feedback.type = 'CALL';
  feedback.occurredAt = nowForPicker();
  feedback.result = '';
  feedback.customerFeedback = '';
  feedback.nextSteps = '';
  feedback.complete = false;
  feedbackError.value = '';
  feedbackVisible.value = true;
}
function feedbackContent() {
  return [
    feedback.result.trim() ? '本次执行结果：' + feedback.result.trim() : '',
    feedback.customerFeedback.trim() ? '客户反馈：' + feedback.customerFeedback.trim() : '',
    feedback.nextSteps.trim() ? '下一步安排：' + feedback.nextSteps.trim() : '',
  ]
    .filter(Boolean)
    .join('\n');
}
async function refreshTaskActivities(taskId: string) {
  if (!auth.hasPermission('crm:activity:read')) return;
  const result = await crmApi.list('activity', { taskId, pageSize: 50 });
  if (detail.value?.id === taskId) related.activities = result.items;
}
async function submitFeedback() {
  if (!detail.value || props.resource !== 'task' || feedbackBusy.value) return;
  const task = detail.value;
  feedbackError.value = '';
  if (!feedback.result.trim()) {
    feedbackError.value = '请填写本次实际执行结果';
    return;
  }
  const occurredAt = new Date(feedback.occurredAt.replace(' ', 'T'));
  if (!Number.isFinite(occurredAt.getTime())) {
    feedbackError.value = '请选择有效的实际跟进时间';
    return;
  }
  feedbackBusy.value = true;
  try {
    await crmApi.save('activity', {
      name: '任务跟进：' + task.name,
      type: feedback.type,
      occurredAt: occurredAt.toISOString(),
      content: feedbackContent(),
      taskId: task.id,
      customerId: task.customerId || undefined,
      leadId: task.leadId || undefined,
      opportunityId: task.opportunityId || undefined,
    });
    if (
      feedback.complete &&
      can('update') &&
      !['COMPLETED', 'CANCELLED'].includes(String(task.status))
    ) {
      await crmApi.save('task', { status: 'COMPLETED' }, task.id);
      if (detail.value?.id === task.id) {
        detail.value = {
          ...detail.value,
          status: 'COMPLETED',
          completedAt: new Date().toISOString(),
        };
      }
    }
    await refreshTaskActivities(task.id);
    if (detail.value?.id === task.id) {
      try {
        detail.value = await crmApi.get('task', task.id);
      } catch {
        /* keep the current detail if the refresh fails */
      }
    }
    feedbackVisible.value = false;
    MessagePlugin.success('跟进记录已保存');
  } catch (cause) {
    feedbackError.value = toUserMessage(cause, '跟进记录保存失败，请核对后重试');
  } finally {
    feedbackBusy.value = false;
  }
}
async function completeTask() {
  if (!detail.value || props.resource !== 'task' || !can('update')) return;
  const task = detail.value;
  try {
    await crmApi.save('task', { status: 'COMPLETED' }, task.id);
    if (detail.value?.id === task.id)
      detail.value = {
        ...detail.value,
        status: 'COMPLETED',
        completedAt: new Date().toISOString(),
      };
    MessagePlugin.success('任务已标记为完成');
  } catch (cause) {
    error.value = toUserMessage(cause, '任务状态更新失败');
  }
}
async function showDetail(row: CrmRecord, loaded = false) {
  const resource = props.resource;
  const request = ++detailGeneration;
  detailController?.abort();
  const controller = new AbortController();
  detailController = controller;
  detailResource.value = resource;
  drawer.value = true;
  detail.value = row;
  tab.value = ['customer', 'lead', 'opportunity'].includes(resource) ? 'documents' : 'base';
  detailBusy.value = true;
  error.value = '';
  related.contacts = [];
  contactPage.value = 1;
  contactTotal.value = 0;
  contactLoading.value = false;
  related.tasks = [];
  related.activities = [];
  related.history = [];
  related.quotes = [];
  related.contracts = [];
  related.tickets = [];
  related.deliveries = [];
  related.successPlans = [];
  related.convertedCustomer = null;
  related.convertedOpportunity = null;
  aiSource.value = null;
  aiSourceError.value = '';
  aiSourceLoading.value = false;
  aiSourceVisible.value = false;
  feedbackVisible.value = false;
  try {
    const current = loaded
      ? row
      : await crmApi.get(resource, row.id, { signal: controller.signal });
    if (request !== detailGeneration) return;
    detail.value = current;
    await hydrateRelationValues(current);
    if (request !== detailGeneration) return;
    if (resource === 'task') void loadAiTaskSource(current.id);

    const contactRecords = async (): Promise<RelatedContact[]> => {
      if (resource === 'customer') {
        if (!auth.hasPermission('crm:contact:read')) return [];
        const result = await crmApi.list('contact', {
          customerId: current.id,
          page: 1,
          pageSize: 20,
        });
        if (request !== detailGeneration) return [];
        contactPage.value = 1;
        contactTotal.value = result.total;
        return result.items.map((contact) => ({ ...contact, source: 'contact' as const }));
      }
      if (resource === 'lead') {
        const snapshot: RelatedContact | null = current.contactName
          ? {
              id: null,
              name: String(current.contactName),
              position: '线索登记信息',
              phone: current.phone ? String(current.phone) : null,
              email: current.email ? String(current.email) : null,
              source: 'lead-snapshot',
              isPrimary: true,
            }
          : null;
        if (typeof current.convertedContactId === 'string' && current.convertedContactId) {
          if (!auth.hasPermission('crm:contact:read')) return snapshot ? [snapshot] : [];
          try {
            const contact = await crmApi.get('contact', current.convertedContactId);
            return [{ ...contact, source: 'contact', isPrimary: true }];
          } catch {
            return snapshot
              ? [snapshot]
              : [{ id: null, name: '关联联系人当前不可查看', source: 'unavailable' }];
          }
        }
        return snapshot ? [snapshot] : [];
      }
      if (resource === 'opportunity' && typeof current.primaryContactId === 'string') {
        if (!auth.hasPermission('crm:contact:read'))
          return [
            { id: null, name: '关联联系人当前不可查看', source: 'unavailable', isPrimary: true },
          ];
        try {
          const contact = await crmApi.get('contact', current.primaryContactId);
          return [{ ...contact, source: 'contact', isPrimary: true }];
        } catch {
          return [
            { id: null, name: '关联联系人当前不可查看', source: 'unavailable', isPrimary: true },
          ];
        }
      }
      return [];
    };

    const parentResource = ['customer', 'lead', 'opportunity'].includes(resource);
    const isCustomer = resource === 'customer';
    const isOpportunity = resource === 'opportunity';
    const param = resource + 'Id';
    const emptyFinance = { items: [] as FinanceRecord[] };
    const emptyTickets = { items: [] as Ticket[] };
    const emptyDeliveries = { items: [] as DeliveryProject[] };
    const emptySuccessPlans = { items: [] as SuccessPlan[] };
    const [
      histories,
      contacts,
      tasks,
      activities,
      quotes,
      contracts,
      tickets,
      deliveries,
      successPlans,
    ] = await Promise.allSettled([
      crmApi.history(resource, current.id),
      contactRecords(),
      parentResource && auth.hasPermission('crm:task:read')
        ? crmApi.list('task', { [param]: current.id, pageSize: 20 })
        : Promise.resolve({ items: [] as CrmRecord[] }),
      resource === 'contact' && auth.hasPermission('crm:activity:read')
        ? crmApi.list('activity', { contactId: current.id, pageSize: 20 })
        : resource === 'task' && auth.hasPermission('crm:activity:read')
          ? crmApi.list('activity', { taskId: current.id, pageSize: 50 })
          : parentResource && auth.hasPermission('crm:activity:read')
            ? crmApi.list('activity', { [param]: current.id, pageSize: 20 })
            : Promise.resolve({ items: [] as CrmRecord[] }),
      (isCustomer || isOpportunity) && auth.hasPermission('crm:quote:read')
        ? financeApi.list('quote', {
            ...(isCustomer ? { customerId: current.id } : { opportunityId: current.id }),
            page: 1,
            pageSize: 20,
          })
        : Promise.resolve(emptyFinance),
      (isCustomer || isOpportunity) && auth.hasPermission('crm:contract:read')
        ? financeApi.list('contract', {
            ...(isCustomer ? { customerId: current.id } : { opportunityId: current.id }),
            page: 1,
            pageSize: 20,
          })
        : Promise.resolve(emptyFinance),
      isCustomer && auth.hasPermission('ops:ticket:read')
        ? ticketsApi.list({ customerId: current.id, page: 1, pageSize: 20 })
        : Promise.resolve(emptyTickets),
      isCustomer && auth.hasPermission('ops:delivery:read')
        ? deliveryApi.list({ customerId: current.id, page: 1, pageSize: 20 })
        : Promise.resolve(emptyDeliveries),
      (isCustomer || isOpportunity) && auth.hasPermission('ops:success:read')
        ? successApi.list({
            ...(isCustomer ? { customerId: current.id } : { opportunityId: current.id }),
            page: 1,
            pageSize: 20,
          })
        : Promise.resolve(emptySuccessPlans),
    ]);
    if (request !== detailGeneration) return;
    if (histories.status === 'fulfilled')
      related.history = histories.value.items.map((h) => ({
        id: h.id,
        title: h.summary,
        time: h.createdAt,
      }));
    if (contacts.status === 'fulfilled') related.contacts = contacts.value;
    if (tasks.status === 'fulfilled') related.tasks = tasks.value.items;
    if (activities.status === 'fulfilled') related.activities = activities.value.items;
    if (quotes.status === 'fulfilled') related.quotes = quotes.value.items;
    if (contracts.status === 'fulfilled') related.contracts = contracts.value.items;
    if (tickets.status === 'fulfilled') related.tickets = tickets.value.items;
    if (deliveries.status === 'fulfilled') related.deliveries = deliveries.value.items;
    if (successPlans.status === 'fulfilled') related.successPlans = successPlans.value.items;

    if (resource === 'lead') {
      const [customer, opportunity] = await Promise.all([
        typeof current.convertedCustomerId === 'string' &&
        current.convertedCustomerId &&
        auth.hasPermission('crm:customer:read')
          ? crmApi
              .get('customer', current.convertedCustomerId)
              .then((record) => ({ id: record.id, name: record.name }))
              .catch(() => null)
          : Promise.resolve(null),
        typeof current.convertedOpportunityId === 'string' &&
        current.convertedOpportunityId &&
        auth.hasPermission('crm:opportunity:read')
          ? crmApi
              .get('opportunity', current.convertedOpportunityId)
              .then((record) => ({ id: record.id, name: record.name }))
              .catch(() => null)
          : Promise.resolve(null),
      ]);
      if (request !== detailGeneration) return;
      related.convertedCustomer = customer;
      related.convertedOpportunity = opportunity;
    }

    const failed = [
      histories,
      contacts,
      tasks,
      activities,
      quotes,
      contracts,
      tickets,
      deliveries,
      successPlans,
    ].find((result) => result.status === 'rejected');
    if (failed?.status === 'rejected')
      error.value = toUserMessage(failed.reason, '部分业务关联资料暂时无法加载');
  } catch (cause) {
    if (request === detailGeneration) error.value = toUserMessage(cause, '详情加载失败');
  } finally {
    if (request === detailGeneration) detailBusy.value = false;
  }
}
async function loadMoreContacts() {
  if (
    props.resource !== 'customer' ||
    !detail.value ||
    contactLoading.value ||
    related.contacts.length >= contactTotal.value
  )
    return;
  const customerId = detail.value.id;
  const request = detailGeneration;
  contactLoading.value = true;
  try {
    const nextPage = contactPage.value + 1;
    const result = await crmApi.list('contact', {
      customerId,
      page: nextPage,
      pageSize: 20,
    });
    if (request !== detailGeneration || detail.value?.id !== customerId) return;
    related.contacts.push(
      ...result.items.map((contact) => ({ ...contact, source: 'contact' as const })),
    );
    contactPage.value = nextPage;
    contactTotal.value = result.total;
  } catch (cause) {
    if (request === detailGeneration) error.value = toUserMessage(cause, '更多联系人暂时无法加载');
  } finally {
    if (request === detailGeneration) contactLoading.value = false;
  }
}
function beginAction(row: CrmRecord, type: 'stage' | 'convert') {
  actionRow.value = row;
  action.value = type;
  reason.value = '';
  existingCustomer.value = '';
  createOpportunity.value = true;
  stage.value =
    OPPORTUNITY_STAGES[
      OPPORTUNITY_STAGES.indexOf(row.stage as (typeof OPPORTUNITY_STAGES)[number]) + 1
    ] || 'LOST';
}
async function submitAction() {
  if (!actionRow.value) return;
  actionBusy.value = true;
  try {
    if (action.value === 'stage')
      await crmApi.stage(actionRow.value.id, {
        stage: stage.value,
        reason: reason.value || undefined,
      });
    else {
      const result = await crmApi.convert(actionRow.value.id, {
        customerId: existingCustomer.value || undefined,
        createOpportunity: createOpportunity.value,
      });
      MessagePlugin.success('已创建客户关系：' + result.customer.name);
    }
    action.value = null;
    await load();
  } catch {
    /* Shared HTTP client displays the error. */
  } finally {
    actionBusy.value = false;
  }
}
function follow() {
  if (detail.value)
    void router.push({
      path: '/crm/activities',
      query: { parent: props.resource, parentId: detail.value.id, create: '1' },
    });
}
watch(
  () => [props.resource, route.query.recordId, route.query.stage],
  async () => {
    const navigation = ++routeGeneration;
    const resource = props.resource;
    const recordId = route.query.recordId;
    resetDetail();
    rows.value = [];
    leadView.value = 'visible';
    opportunityView.value = 'visible';
    mode.value = 'list';
    board.value = null;
    sourceStats.value = null;
    page.current = 1;
    status.value =
      props.resource === 'opportunity' && statuses.opportunity.includes(String(route.query.stage))
        ? String(route.query.stage)
        : '';
    search.value = '';
    drawer.value = false;
    formVisible.value = false;
    highlightedId.value = '';
    if (typeof recordId === 'string' && recordId.trim()) {
      sort.value = 'createdAt';
      order.value = 'DESC';
    }
    const generation = detailGeneration;
    const loaded = await load();
    if (!loaded || navigation !== routeGeneration || generation !== detailGeneration) return;
    if (route.query.create === '1' && resource === 'activity') edit(null);
    if (typeof recordId === 'string' && recordId.trim()) {
      const controller = new AbortController();
      detailController = controller;
      try {
        const record = await crmApi.get(resource, recordId, { signal: controller.signal });
        if (navigation !== routeGeneration || generation !== detailGeneration) return;
        highlightedId.value = recordId;
        await showDetail(record, true);
      } catch (e) {
        if (navigation === routeGeneration && generation === detailGeneration)
          error.value = toUserMessage(e, '当前记录不可访问');
      }
    }
  },
  { immediate: true, flush: 'sync' },
);
</script>

<template>
  <div class="doccrm-page crm-business">
    <AppPageHeader
      :title="
        resource === 'activity' ? '跟进记录' : resource === 'contact' ? '联系人' : title + '管理'
      "
      :description="descriptions[resource]"
    >
      <template #actions
        ><t-button variant="outline" :loading="loading" @click="load"
          ><template #icon><RefreshIcon /></template>刷新</t-button
        ><t-button v-if="can('create')" @click="edit(null)"
          ><template #icon><AddIcon /></template>新建{{ title }}</t-button
        ></template
      >
    </AppPageHeader>
    <div class="crm-panel">
      <PageToolbar>
        <SearchInput
          v-model="search"
          :placeholder="'搜索' + title + '名称'"
          @search="applyFilter"
        />
        <t-select
          v-if="statuses[resource].length && resource !== 'activity'"
          v-model="status"
          clearable
          placeholder="全部状态"
          :options="statuses[resource].map((s) => ({ label: label(s), value: s }))"
          @change="applyFilter"
        />
        <t-select
          v-model="sort"
          :options="[
            { label: '按最近创建', value: 'createdAt' },
            { label: '按最近更新', value: 'updatedAt' },
            { label: '按名称排序', value: 'name' },
          ]"
          @change="applyFilter"
        />
        <template #actions
          ><t-space v-if="resource === 'opportunity'" size="small"
            ><t-button
              size="small"
              :theme="mode === 'list' ? 'primary' : 'default'"
              variant="outline"
              :aria-pressed="mode === 'list'"
              @click="setMode('list')"
              >列表</t-button
            ><t-button
              size="small"
              :theme="mode === 'board' ? 'primary' : 'default'"
              variant="outline"
              :aria-pressed="mode === 'board'"
              @click="setMode('board')"
              >阶段看板</t-button
            ></t-space
          ><t-space v-if="resource === 'opportunity'" size="small"
            ><t-button
              size="small"
              :theme="opportunityView === 'visible' ? 'primary' : 'default'"
              variant="outline"
              :aria-pressed="opportunityView === 'visible'"
              @click="setOpportunityView('visible')"
              >可见商机</t-button
            ><t-button
              size="small"
              :theme="opportunityView === 'mine' ? 'primary' : 'default'"
              variant="outline"
              :aria-pressed="opportunityView === 'mine'"
              @click="setOpportunityView('mine')"
              >我的商机</t-button
            ></t-space
          ><t-space v-if="resource === 'lead'" size="small"
            ><t-button
              size="small"
              :theme="leadView === 'visible' ? 'primary' : 'default'"
              variant="outline"
              :aria-pressed="leadView === 'visible'"
              @click="setLeadView('visible')"
              >可见线索</t-button
            ><t-button
              size="small"
              :theme="leadView === 'mine' ? 'primary' : 'default'"
              variant="outline"
              :aria-pressed="leadView === 'mine'"
              @click="setLeadView('mine')"
              >我的线索</t-button
            ></t-space
          ><span class="doccrm-text-secondary">共 {{ page.total }} 条</span
          ><t-button
            v-if="selected.length && can('delete')"
            theme="danger"
            variant="outline"
            @click="remove(selected)"
            >删除所选 {{ selected.length }} 条</t-button
          ></template
        >
      </PageToolbar>
      <LeadSourceSummary v-if="resource === 'lead' && sourceStats && !error" :data="sourceStats" />
      <ErrorState v-if="error" :message="error" @retry="load" />
      <t-loading
        v-else-if="resource === 'opportunity' && mode === 'board'"
        :loading="loading"
        show-overlay
        ><OpportunityBoardView
          :columns="board?.columns || []"
          :can-update="can('update')"
          :customer-name="(id) => relationName('customerId', id)"
          @open="showDetail"
          @advance="(row) => beginAction(row, 'stage')"
          @more="moreStage"
      /></t-loading>
      <DataTable
        v-else
        :data="rows"
        :columns="columns"
        :loading="loading"
        :row-class-name="highlightedRowClass"
        :selected-row-keys="selected"
        @select-change="(keys: string[]) => (selected = keys)"
      >
        <template #name="{ row }"
          ><t-link class="crm-record-link" @click="showDetail(row)">{{ row.name }}</t-link>
          <div
            v-if="row.customerCode || row.leadCode || row.opportunityCode"
            class="crm-record-code"
          >
            {{
              (row.customerCode || row.leadCode || row.opportunityCode).slice(0, 16).toUpperCase()
            }}
          </div></template
        >
        <template #customerId="{ row }">{{ relationName('customerId', row.customerId) }}</template>
        <template #amount="{ row }"
          ><span class="crm-money">{{
            formatCurrency(row.amount ?? row.estimatedAmount, row.currency)
          }}</span></template
        >
        <template #status="{ row }"><StatusTag :status="row.stage || row.status" /></template>
        <template #type="{ row }">{{ label(row.type) }}</template>
        <template #isPrimary="{ row }"
          ><t-tag v-if="row.isPrimary" variant="light" theme="primary">主要联系人</t-tag
          ><span v-else>—</span></template
        >
        <template #updatedAt="{ row }">{{ formatDate(row.updatedAt) }}</template><template
          #dueAt="{ row }"
          >{{ formatDate(row.dueAt) }}</template
        ><template #occurredAt="{ row }">{{ formatDate(row.occurredAt) }}</template>
        <template #actions="{ row }"
          ><t-space size="small"
            ><t-link
              v-if="
                can('update') && row.status !== 'CONVERTED' && !['WON', 'LOST'].includes(row.stage)
              "
              @click="edit(row)"
              >编辑</t-link
            ><t-link
              v-if="resource === 'lead' && row.status === 'QUALIFIED' && can('update')"
              @click="beginAction(row, 'convert')"
              >转化</t-link
            ><t-link
              v-if="
                resource === 'opportunity' && !['WON', 'LOST'].includes(row.stage) && can('update')
              "
              @click="beginAction(row, 'stage')"
              >推进</t-link
            ><t-link v-if="can('delete')" theme="danger" @click="remove([row.id])"
              >删除</t-link
            ></t-space
          ></template
        >
        <template #empty><EmptyState :title="'还没有' + title" /></template>
      </DataTable>
      <div v-if="mode === 'list'" class="crm-pagination">
        <t-pagination
          v-model="page.current"
          v-model:page-size="page.pageSize"
          :total="page.total"
          :page-size-options="[20, 50, 100]"
          @change="load"
        />
      </div>
    </div>

    <FormDialog
      v-model:visible="formVisible"
      :title="(editing ? '编辑' : '新建') + title"
      dialog-class="crm-business-form-dialog"
      :busy="saving"
      @confirm="save"
    >
      <t-form ref="form" :data="draft" :rules="rules" label-align="top" class="crm-form">
        <t-form-item
          v-for="field in formFields"
          :key="field.key"
          :label="field.label"
          :name="field.key"
          :class="{ 'crm-form__wide': field.type === 'textarea' }"
        >
          <RemoteRecordSelect
            v-if="field.relation"
            v-model="draft[field.key]"
            :scope-key="
              field.relation + ':' + (field.relation === 'contact' ? draft.customerId : '')
            "
            :load-page="(q: string, currentPage: number) => relationOptions(field, q, currentPage)"
            :selected-label="relationLabels[field.relation + ':' + draft[field.key]]"
            :placeholder="'搜索' + field.label"
            @update:model-value="(value: string) => onFieldChange(field.key, value)"
          />
          <t-select
            v-else-if="field.type === 'select'"
            v-model="draft[field.key]"
            :options="fieldOptions(field)"
            :popup-props="
              field.key === 'decisionRole'
                ? {
                    overlayClassName: 'crm-decision-role-popup',
                    overlayInnerStyle: {
                      maxHeight: '240px',
                      overflowY: 'auto',
                      overscrollBehavior: 'contain',
                    },
                  }
                : undefined
            "
            clearable
            :filterable="field.key !== 'decisionRole'"
            :placeholder="'选择' + field.label"
          />
          <t-switch
            v-else-if="field.type === 'boolean'"
            :value="draft[field.key] === 'true'"
            @change="(v: boolean) => (draft[field.key] = String(v))"
          />
          <t-date-picker
            v-else-if="field.type === 'date' || field.type === 'datetime'"
            v-model="draft[field.key]"
            :allow-input="true"
            :enable-time-picker="field.type === 'datetime'"
            :format="field.type === 'datetime' ? 'YYYY-MM-DD HH:mm' : 'YYYY-MM-DD'"
            :value-type="field.type === 'datetime' ? 'YYYY-MM-DD HH:mm:ss' : 'YYYY-MM-DD'"
            clearable
          />
          <t-textarea
            v-else-if="field.type === 'textarea'"
            v-model="draft[field.key]"
            :maxlength="10000"
            :autosize="{ minRows: 3, maxRows: 6 }"
          />
          <t-input
            v-else
            v-model="draft[field.key]"
            :placeholder="field.type === 'money' ? '0.00' : '请输入' + field.label"
            :maxlength="field.type === 'money' ? 19 : 500"
          />
        </t-form-item>
        <t-form-item label="负责人" name="ownerId"
          ><RemoteRecordSelect
            v-model="draft.ownerId"
            :scope-key="
              'crm-owner:' + resource + ':' + (editing ? 'update:' + editing.id : 'create')
            "
            :load-page="ownerOptions"
            :selected-label="ownerLabel"
            :disabled="!canAssignOwner"
            :empty-text="
              canAssignOwner
                ? '当前没有符合业务权限要求的可分配人员。'
                : '当前账号没有分配业务负责人的权限'
            "
            placeholder="搜索负责人"
            @update:model-value="onOwnerChange" /></t-form-item
      ></t-form>
    </FormDialog>

    <BusinessShareDialog
      v-if="detail && can('share')"
      v-model:visible="shareVisible"
      :resource="resource"
      :path="sharePath"
      :record-id="detail.id"
      :name="detail.name"
    />
    <FormDialog
      v-model:visible="releaseVisible"
      title="确认移入公海"
      :busy="releaseBusy"
      @confirm="releaseToPool"
      ><t-alert
        theme="warning"
        message="移入后当前业务及其资料将从原数据范围隐藏。存在未完成商机或有效合同的客户需先完成业务交接。" /><t-textarea
        v-model="releaseReason"
        :maxlength="500"
        placeholder="填写回收原因"
    /></FormDialog>
    <DetailDrawer v-model:visible="drawer" :title="detail?.name || title + '详情'">
      <t-loading :loading="detailBusy" show-overlay>
        <div v-if="detail" class="crm-detail">
          <BusinessDetailHeader :title="detail.name" :updated-at="formatDate(detail.updatedAt)">
            <template v-if="detail.stage || detail.status" #status>
              <StatusTag :status="detail.stage || detail.status" />
            </template>
            <t-button
              v-if="
                ['customer', 'lead'].includes(resource) &&
                can('update') &&
                auth.hasPermission(`crm:${resource}:pool:release`)
              "
              size="small"
              variant="outline"
              @click="
                releaseReason = '';
                releaseVisible = true;
              "
              >移入公海</t-button
            >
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
              v-if="can('share')"
              size="small"
              variant="outline"
              @click="shareVisible = true"
              >共享权限</t-button
            >
            <t-button
              v-if="
                ['customer', 'lead', 'opportunity'].includes(resource) &&
                auth.hasPermission('crm:activity:create')
              "
              size="small"
              @click="follow"
              >新增跟进</t-button
            >
          </BusinessDetailHeader>
          <t-space
            v-if="
              resource === 'contact' && detail.customerId && auth.hasPermission('crm:customer:read')
            "
            break-line
          >
            <t-button
              size="small"
              variant="text"
              @click="
                router.push({ path: '/crm/customers', query: { recordId: detail.customerId } })
              "
              >所属客户：{{ relationName('customerId', detail.customerId) }}</t-button
            >
          </t-space>
          <t-space v-else-if="resource === 'activity'" break-line>
            <t-button
              v-if="detail.customerId && auth.hasPermission('crm:customer:read')"
              size="small"
              variant="text"
              @click="
                router.push({ path: '/crm/customers', query: { recordId: detail.customerId } })
              "
              >客户：{{ relationName('customerId', detail.customerId) }}</t-button
            ><t-button
              v-if="detail.contactId && auth.hasPermission('crm:contact:read')"
              size="small"
              variant="text"
              @click="router.push({ path: '/crm/contacts', query: { recordId: detail.contactId } })"
              >联系人：{{ relationName('contactId', detail.contactId) }}</t-button
            ><t-button
              v-if="detail.opportunityId && auth.hasPermission('crm:opportunity:read')"
              size="small"
              variant="text"
              @click="
                router.push({
                  path: '/crm/opportunities',
                  query: { recordId: detail.opportunityId },
                })
              "
              >商机：{{ relationName('opportunityId', detail.opportunityId) }}</t-button
            ><t-button
              v-if="detail.leadId && auth.hasPermission('crm:lead:read')"
              size="small"
              variant="text"
              @click="router.push({ path: '/crm/leads', query: { recordId: detail.leadId } })"
              >线索：{{ relationName('leadId', detail.leadId) }}</t-button
            >
          </t-space>
          <t-space v-else-if="resource === 'task'" break-line>
            <t-button
              v-if="detail.customerId && auth.hasPermission('crm:customer:read')"
              size="small"
              variant="text"
              @click="
                router.push({ path: '/crm/customers', query: { recordId: detail.customerId } })
              "
              >客户：{{ relationName('customerId', detail.customerId) }}</t-button
            ><t-button
              v-if="detail.opportunityId && auth.hasPermission('crm:opportunity:read')"
              size="small"
              variant="text"
              @click="
                router.push({
                  path: '/crm/opportunities',
                  query: { recordId: detail.opportunityId },
                })
              "
              >商机：{{ relationName('opportunityId', detail.opportunityId) }}</t-button
            ><t-button
              v-if="detail.leadId && auth.hasPermission('crm:lead:read')"
              size="small"
              variant="text"
              @click="router.push({ path: '/crm/leads', query: { recordId: detail.leadId } })"
              >线索：{{ relationName('leadId', detail.leadId) }}</t-button
            >
          </t-space>
          <t-tabs v-model="tab">
            <t-tab-panel value="base" label="基础信息"
              ><div v-if="resource === 'task' && aiSource" class="crm-task-source-line">
                任务来源：<strong>{{ aiSource.aiCreated ? 'AI 工作台' : '人工创建' }}</strong>
                <t-tag v-if="aiSource.aiCreated" theme="primary" variant="light" size="small"
                  >AI 分析来源可追溯</t-tag
                >
              </div>
              <dl class="crm-detail-grid">
                <div>
                  <dt>负责人</dt>
                  <dd>{{ recordOwnerName(detail) }}</dd>
                </div>
                <div
                  v-for="field in formFields.filter(
                    (item) => !(resource === 'task' && item.key === 'description'),
                  )"
                  :key="field.key"
                >
                  <dt>{{ field.label }}</dt>
                  <dd>
                    {{
                      field.relation
                        ? relationName(field.key, detail[field.key as keyof CrmRecord])
                        : field.type === 'boolean'
                          ? detail[field.key as keyof CrmRecord]
                            ? '是'
                            : '否'
                          : field.type === 'datetime' || field.type === 'date'
                            ? formatDate(String(detail[field.key as keyof CrmRecord] || ''))
                            : label(detail[field.key as keyof CrmRecord])
                    }}
                  </dd>
                </div>
              </dl>
              <section v-if="resource === 'task'" class="crm-task-description">
                <h3>任务说明</h3>
                <p>{{ detail.description || '—' }}</p>
              </section>
              <section
                v-if="resource === 'task' && (aiSource?.aiCreated || aiSourceError)"
                class="crm-ai-task-panel"
              >
                <div class="crm-ai-task-panel__heading">
                  <strong>AI 跟进建议</strong>
                  <t-tag v-if="aiSource?.aiCreated" theme="primary" variant="light" size="small"
                    >来源：AI 工作台</t-tag
                  >
                </div>
                <p v-if="aiSourceLoading" class="doccrm-text-secondary">正在加载 AI 建议…</p>
                <p v-else-if="aiSourceError" class="doccrm-text-secondary">
                  {{ aiSourceError }}
                </p>
                <p v-else-if="aiSource?.accessRestricted" class="doccrm-text-secondary">
                  {{ aiSource.message || '当前无权查看 AI 分析来源的详细内容。' }}
                </p>
                <template v-else-if="aiSource?.suggestion">
                  <dl class="crm-ai-task-grid">
                    <div>
                      <dt>为什么建议创建此任务</dt>
                      <dd>{{ aiSource.suggestion.reason }}</dd>
                    </div>
                    <div v-if="aiSource.descriptionAdopted">
                      <dt>AI 建议采用情况</dt>
                      <dd>任务说明已采用本次 AI 建议的跟进目标、执行事项和完成标准。</dd>
                    </div>
                    <template v-else>
                      <div>
                        <dt>AI 建议跟进目标</dt>
                        <dd>{{ aiSource.suggestion.goal }}</dd>
                      </div>
                      <div>
                        <dt>AI 建议执行事项</dt>
                        <dd>
                          <ol>
                            <li
                              v-for="(step, index) in aiSource.suggestion.executionSteps"
                              :key="index"
                            >
                              {{ step }}
                            </li>
                          </ol>
                        </dd>
                      </div>
                      <div>
                        <dt>AI 建议完成标准</dt>
                        <dd>{{ aiSource.suggestion.completionCriteria }}</dd>
                      </div>
                    </template>
                    <div v-if="aiSource.suggestion.priorityReason">
                      <dt>优先级依据</dt>
                      <dd>{{ aiSource.suggestion.priorityReason }}</dd>
                    </div>
                  </dl>
                  <t-space>
                    <t-button size="small" variant="outline" @click="aiSourceVisible = true"
                      >查看原始 AI 分析来源</t-button
                    >
                    <t-button
                      v-if="aiSource.conversationId"
                      size="small"
                      variant="text"
                      @click="
                        router.push({
                          path: '/ai',
                          query: {
                            conversationId: aiSource.conversationId,
                            runId: aiSource.runId,
                          },
                        })
                      "
                      >在 AI 工作台打开</t-button
                    >
                  </t-space>
                </template>
                <template v-else-if="aiSource?.aiCreated">
                  <p class="doccrm-text-secondary">
                    该任务由 AI 工作台手动填写创建，未采用 AI 生成的任务建议。
                  </p>
                </template>
              </section></t-tab-panel
            >
            <t-tab-panel
              v-if="['lead', 'customer', 'opportunity'].includes(resource)"
              value="documents"
              label="协同文档"
            >
              <DocumentBindingsPanel
                v-if="documentContext && tab === 'documents'"
                :key="documentContext.type + ':' + documentContext.id"
                :business-type="documentContext.type"
                :business-id="documentContext.id"
                :can-manage="can('update')"
              />
            </t-tab-panel>
            <t-tab-panel
              v-if="['customer', 'lead', 'opportunity'].includes(resource)"
              value="relations"
              label="联系人与关系"
              ><div
                v-for="contact in related.contacts"
                :key="contact.id || contact.name"
                class="crm-related"
              >
                <t-link
                  v-if="contact.id"
                  @click="router.push({ path: '/crm/contacts', query: { recordId: contact.id } })"
                  >{{ contact.name }}</t-link><strong v-else>{{ contact.name }}</strong>
                <span>{{
                  contact.source === 'lead-snapshot'
                    ? '线索登记信息'
                    : contact.position || '未填写职务'
                }}</span>
                <span>{{ contact.phone || '未填写电话' }}</span>
                <span>{{ contact.email || '未填写邮箱' }}</span>
                <t-tag v-if="contact.isPrimary" variant="light" theme="primary">主要联系人</t-tag>
              </div>
              <EmptyState
                v-if="!related.contacts.length"
                :title="
                  resource === 'opportunity'
                    ? '尚未指定主要联系人'
                    : auth.hasPermission('crm:contact:read')
                      ? '暂无关联联系人'
                      : '当前账号无权查看联系人'
                "
              /><t-button
                v-if="resource === 'customer' && related.contacts.length < contactTotal"
                variant="outline"
                :loading="contactLoading"
                @click="loadMoreContacts"
                >加载更多联系人</t-button
              ><t-button
                v-if="auth.hasPermission('graph:read')"
                variant="outline"
                @click="
                  router.push({ path: '/graph', query: { kind: resource, recordId: detail.id } })
                "
                >查看业务关系图谱</t-button
              ></t-tab-panel
            >
            <t-tab-panel
              v-if="['customer', 'lead', 'opportunity'].includes(resource)"
              value="business"
              label="业务关联"
              ><template v-if="resource === 'customer'">
                <section class="crm-related-section">
                  <h3>报价记录</h3>
                  <article v-for="quote in related.quotes" :key="quote.id" class="crm-related">
                    <t-link
                      @click="
                        router.push({ path: '/finance/quotes', query: { recordId: quote.id } })
                      "
                      >{{ quote.name }}</t-link
                    >
                    <span
                      >{{ label(quote.status) }} ·
                      {{ formatCurrency(quote.totalAmount, quote.currency) }}</span
                    >
                  </article>
                  <EmptyState v-if="!related.quotes.length" title="暂无可查看的报价记录" />
                </section>
                <section class="crm-related-section">
                  <h3>合同记录</h3>
                  <article
                    v-for="contract in related.contracts"
                    :key="contract.id"
                    class="crm-related"
                  >
                    <t-link
                      @click="
                        router.push({
                          path: '/finance/contracts',
                          query: { recordId: contract.id },
                        })
                      "
                      >{{ contract.name }}</t-link
                    >
                    <span
                      >{{ label(contract.status) }} ·
                      {{ formatCurrency(contract.amount, contract.currency) }}</span
                    >
                  </article>
                  <EmptyState v-if="!related.contracts.length" title="暂无可查看的合同记录" />
                </section>
                <section class="crm-related-section">
                  <h3>服务工单</h3>
                  <article v-for="ticket in related.tickets" :key="ticket.id" class="crm-related">
                    <t-link
                      @click="
                        router.push({ path: '/service/tickets', query: { recordId: ticket.id } })
                      "
                      >{{ ticket.name }}</t-link
                    >
                    <span>{{ TICKET_LABELS[ticket.status] || '处理中' }}</span>
                  </article>
                  <EmptyState v-if="!related.tickets.length" title="暂无可查看的服务工单" />
                </section>
                <section class="crm-related-section">
                  <h3>交付项目</h3>
                  <article
                    v-for="project in related.deliveries"
                    :key="project.id"
                    class="crm-related"
                  >
                    <t-link
                      @click="router.push({ path: '/delivery', query: { recordId: project.id } })"
                      >{{ project.name }}</t-link
                    >
                    <span
                      >{{ DELIVERY_LABELS[project.status] || project.status }} ·
                      {{ project.startDate }} 至 {{ project.dueDate }}</span
                    >
                  </article>
                  <EmptyState v-if="!related.deliveries.length" title="暂无可查看的交付项目" />
                </section>
                <section class="crm-related-section">
                  <h3>客户成功计划</h3>
                  <article v-for="plan in related.successPlans" :key="plan.id" class="crm-related">
                    <t-link
                      @click="
                        router.push({ path: '/customer-success', query: { recordId: plan.id } })
                      "
                      >{{ plan.name }}</t-link
                    >
                    <span
                      >{{ SUCCESS_LABELS[plan.status] || plan.status }} ·
                      {{ SUCCESS_LABELS[plan.health] || plan.health }}</span
                    >
                  </article>
                  <EmptyState
                    v-if="!related.successPlans.length"
                    title="暂无可查看的客户成功计划"
                  />
                </section>
              </template>
              <template v-else-if="resource === 'opportunity'">
                <section class="crm-related-section">
                  <h3>关联报价</h3>
                  <article v-for="quote in related.quotes" :key="quote.id" class="crm-related">
                    <t-link
                      @click="
                        router.push({ path: '/finance/quotes', query: { recordId: quote.id } })
                      "
                      >{{ quote.name }}</t-link
                    >
                    <span
                      >{{ label(quote.status) }} ·
                      {{ formatCurrency(quote.totalAmount, quote.currency) }}</span
                    >
                  </article>
                  <EmptyState v-if="!related.quotes.length" title="暂无可查看的关联报价" />
                </section>
                <section class="crm-related-section">
                  <h3>关联合同</h3>
                  <article
                    v-for="contract in related.contracts"
                    :key="contract.id"
                    class="crm-related"
                  >
                    <t-link
                      @click="
                        router.push({
                          path: '/finance/contracts',
                          query: { recordId: contract.id },
                        })
                      "
                      >{{ contract.name }}</t-link
                    >
                    <span
                      >{{ label(contract.status) }} ·
                      {{ formatCurrency(contract.amount, contract.currency) }}</span
                    >
                  </article>
                  <EmptyState v-if="!related.contracts.length" title="暂无可查看的关联合同" />
                </section>
                <section class="crm-related-section">
                  <h3>客户成功计划</h3>
                  <article v-for="plan in related.successPlans" :key="plan.id" class="crm-related">
                    <t-link
                      @click="
                        router.push({ path: '/customer-success', query: { recordId: plan.id } })
                      "
                      >{{ plan.name }}</t-link
                    >
                    <span>{{ SUCCESS_LABELS[plan.status] || plan.status }}</span>
                  </article>
                  <EmptyState
                    v-if="!related.successPlans.length"
                    title="暂无可查看的客户成功计划"
                  />
                </section>
              </template>
              <template v-else>
                <section class="crm-related-section">
                  <h3>线索转化结果</h3>
                  <article v-if="related.convertedCustomer" class="crm-related">
                    <t-link
                      @click="
                        router.push({
                          path: '/crm/customers',
                          query: { recordId: related.convertedCustomer.id },
                        })
                      "
                      >客户：{{ related.convertedCustomer.name }}</t-link
                    >
                  </article>
                  <article v-if="related.convertedOpportunity" class="crm-related">
                    <t-link
                      @click="
                        router.push({
                          path: '/crm/opportunities',
                          query: { recordId: related.convertedOpportunity.id },
                        })
                      "
                      >商机：{{ related.convertedOpportunity.name }}</t-link
                    >
                  </article>
                  <EmptyState
                    v-if="!related.convertedCustomer && !related.convertedOpportunity"
                    :title="
                      detail?.status === 'CONVERTED'
                        ? '转化后的业务资料当前不可查看'
                        : '该线索尚未完成转化'
                    "
                  />
                </section> </template
            ></t-tab-panel>
            <t-tab-panel
              v-if="['customer', 'lead', 'opportunity', 'contact'].includes(resource)"
              value="tasks"
              :label="resource === 'contact' ? '跟进记录' : '任务与跟进'"
              ><template v-if="resource !== 'contact'">
                <h3>关联任务</h3>
                <div v-for="item in related.tasks" :key="item.id" class="crm-related">
                  <strong>{{ item.name }}</strong><StatusTag :status="item.status" /><span>{{
                    formatDate(item.dueAt)
                  }}</span>
                </div>
                <EmptyState v-if="!related.tasks.length" title="暂无关联任务" />
              </template>
              <h3>近期跟进</h3>
              <div v-for="item in related.activities" :key="item.id" class="crm-related">
                <strong>{{ item.name }}</strong>
                <p>{{ item.content }}</p>
              </div>
              <EmptyState v-if="!related.activities.length" title="暂无跟进记录"
            /></t-tab-panel>
            <t-tab-panel v-if="resource === 'task'" value="feedback" label="执行反馈"
              ><div class="crm-feedback-heading">
                <div>
                  <h3>执行反馈</h3>
                  <p class="doccrm-text-secondary">
                    AI 建议只是行动依据；这里只记录实际发生的跟进和客户反馈。
                  </p>
                </div>
                <t-space>
                  <t-button
                    v-if="auth.hasPermission('crm:activity:create')"
                    size="small"
                    @click="openFeedback"
                    >记录跟进</t-button
                  >
                  <t-button
                    v-if="
                      can('update') && !['COMPLETED', 'CANCELLED'].includes(String(detail.status))
                    "
                    size="small"
                    variant="outline"
                    @click="completeTask"
                    >标记完成</t-button
                  >
                </t-space>
              </div>
              <p v-if="aiSource?.suggestion" class="crm-feedback-hint">
                AI 最初建议的跟进目标、执行事项和完成标准见“基础信息”中的“AI 跟进建议”。
              </p>
              <div v-for="item in related.activities" :key="item.id" class="crm-related">
                <strong>{{ item.name }}</strong>
                <span>{{ formatDate(item.occurredAt) }}</span>
                <p class="crm-pre-line">{{ item.content }}</p>
              </div>
              <EmptyState
                v-if="!related.activities.length"
                title="暂未记录实际执行结果"
                description="任务完成后，请记录本次执行结果和客户反馈。"
            /></t-tab-panel>
            <t-tab-panel value="history" label="变更与审计"
              ><Timeline :items="related.history" /><EmptyState
                v-if="!related.history.length"
                title="暂无变更记录"
            /></t-tab-panel>
            <t-tab-panel
              v-if="
                ['customer', 'lead', 'opportunity'].includes(resource) &&
                auth.hasPermission('ai:workspace:use')
              "
              value="insights"
              label="业务智能"
              ><p>基于当前授权的业务指标与文档分析风险、事实及下一步建议。</p>
              <t-button
                @click="
                  router.push({
                    path: '/intelligence',
                    query: { kind: resource, recordId: detail.id },
                  })
                "
                >分析当前业务</t-button
              ></t-tab-panel
            >
            <t-tab-panel v-if="resource === 'customer'" value="lifecycle" label="全生命周期"
              ><CustomerLifecyclePanel :customer-id="detail.id"
            /></t-tab-panel>
          </t-tabs>
        </div>
      </t-loading>
    </DetailDrawer>

    <t-dialog
      v-model:visible="aiSourceVisible"
      header="AI 分析来源"
      width="min(760px, calc(100vw - 24px))"
      :footer="false"
      :close-on-overlay-click="true"
    >
      <div v-if="aiSource" class="crm-ai-source">
        <p v-if="aiSource.accessRestricted" class="doccrm-text-secondary">
          {{ aiSource.message || '当前无权查看 AI 分析来源的详细内容。' }}
        </p>
        <template v-else>
          <dl class="crm-detail-grid">
            <div>
              <dt>原始分析问题</dt>
              <dd>{{ aiSource.question || '—' }}</dd>
            </div>
            <div>
              <dt>生成时间</dt>
              <dd>{{ formatDate(aiSource.createdAt) }}</dd>
            </div>
            <div>
              <dt>任务来源</dt>
              <dd>AI 工作台</dd>
            </div>
          </dl>
          <section class="crm-ai-source__evidence">
            <h3>本次采用的证据</h3>
            <article v-for="item in aiSource.evidence || []" :key="item.ref" class="crm-related">
              <strong>{{ item.name }}</strong>
              <span>{{ item.locator }}</span>
              <p>{{ item.sourceType === 'business' ? 'CRM 结构化资料' : '已授权业务文档' }}</p>
            </article>
            <EmptyState v-if="!aiSource.evidence?.length" title="暂无可展示的证据" />
          </section>
          <details v-if="aiSource.answer" class="crm-ai-source__answer">
            <summary>查看完整 AI 分析</summary>
            <p class="crm-pre-line">{{ aiSource.answer }}</p>
          </details>
          <t-button
            v-if="aiSource.conversationId"
            size="small"
            variant="outline"
            @click="
              router.push({
                path: '/ai',
                query: { conversationId: aiSource.conversationId, runId: aiSource.runId },
              })
            "
            >在 AI 工作台打开原始分析</t-button
          >
        </template>
      </div>
    </t-dialog>

    <FormDialog
      v-model:visible="feedbackVisible"
      title="记录任务跟进"
      :busy="feedbackBusy"
      width="560px"
      confirm-text="保存跟进"
      @confirm="submitFeedback"
      ><t-alert v-if="feedbackError" theme="error" :message="feedbackError" /><t-alert
        theme="info"
        message="请只记录已经实际发生的沟通；AI 建议不会自动记为已执行。"
      /><t-form :data="feedback" label-align="top"
        ><t-form-item label="实际跟进方式"
          ><t-select
            v-model="feedback.type"
            :options="[
              { value: 'CALL', label: '电话沟通' },
              { value: 'VISIT', label: '上门拜访' },
              { value: 'MEETING', label: '会议沟通' },
              { value: 'EMAIL', label: '邮件沟通' },
              { value: 'OTHER', label: '其他方式' },
            ]" /></t-form-item
        ><t-form-item label="实际跟进时间" required
          ><t-date-picker
            v-model="feedback.occurredAt"
            enable-time
            format="YYYY-MM-DD HH:mm" /></t-form-item
        ><t-form-item label="本次执行结果" required
          ><t-textarea
            v-model="feedback.result"
            :maxlength="2000"
            :autosize="{ minRows: 3 }"
            placeholder="记录实际完成的事项和结果" /></t-form-item
        ><t-form-item label="客户反馈"
          ><t-textarea
            v-model="feedback.customerFeedback"
            :maxlength="2000"
            :autosize="{ minRows: 2 }"
            placeholder="客户明确表达的反馈；没有实际反馈可留空" /></t-form-item
        ><t-form-item label="下一步安排"
          ><t-textarea
            v-model="feedback.nextSteps"
            :maxlength="1000"
            :autosize="{ minRows: 2 }"
            placeholder="下一步行动、时间或责任人；未确定可留空" /></t-form-item
        ><t-form-item v-if="can('update')"
          ><t-checkbox v-model="feedback.complete">同时将任务标记为已完成</t-checkbox></t-form-item
        ></t-form
      ></FormDialog
    >

    <t-dialog
      :visible="action !== null"
      :header="action === 'stage' ? '推进商机阶段' : '转化合格线索'"
      :confirm-btn="{ content: action === 'stage' ? '确认推进' : '确认转化', loading: actionBusy }"
      :close-on-overlay-click="false"
      @close="action = null"
      @confirm="submitAction"
    >
      <t-form label-align="top">
        <template v-if="action === 'stage'"
          ><t-form-item label="下一销售阶段"
            ><t-select
              v-model="stage"
              :options="
                [
                  ...OPPORTUNITY_STAGES.filter(
                    (s, i) =>
                      s !== 'DISCOVERY' &&
                      i ===
                        OPPORTUNITY_STAGES.indexOf(
                          actionRow?.stage as (typeof OPPORTUNITY_STAGES)[number],
                        ) +
                          1,
                  ),
                  'LOST',
                ].map((s) => ({ label: label(s), value: s }))
              " /></t-form-item
          ><t-form-item label="成交 / 丢单原因"
            ><t-textarea
              v-model="reason"
              placeholder="关闭商机时必须填写原因"
              :maxlength="2000" /></t-form-item
        ></template>
        <template v-else
          ><t-alert
            theme="info"
            message="原线索会保留。客户、联系人及可选商机在同一事务内创建。" /><t-form-item
            label="关联已有客户（可选）"
            ><RemoteRecordSelect
              v-model="existingCustomer"
              scope-key="lead-convert-customers"
              :load-page="existingCustomerOptions"
              :placeholder="'留空则按企业名称创建客户'" /></t-form-item
          ><t-form-item label="同时创建商机"><t-switch v-model="createOpportunity" /></t-form-item
        ></template>
      </t-form>
    </t-dialog>
  </div>
</template>
