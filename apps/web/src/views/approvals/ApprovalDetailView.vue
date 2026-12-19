<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { CRM_LABELS } from '@doccrm/shared';
import { approvalsApi, approvalLabels, type ApprovalDetail } from '@/services/approvals';
import { ApiError } from '@/services/http';
import { useAuthStore } from '@/stores/auth';
import ApprovalStatusTag from '@/components/crm/ApprovalStatusTag.vue';
import ApprovalActionDialog from '@/components/crm/ApprovalActionDialog.vue';
import ErrorState from '@/components/crm/ErrorState.vue';
import { formatCurrency } from '@/utils/money';
const route = useRoute(),
  router = useRouter(),
  auth = useAuthStore(),
  detail = ref<ApprovalDetail | null>(null),
  loading = ref(false),
  error = ref(''),
  dialog = ref(false),
  action = ref<'approve' | 'reject' | 'withdraw'>('approve');
const myTask = computed(() =>
  detail.value?.status === 'PENDING'
    ? detail.value.tasks.find(
        (t) =>
          t.approverId === auth.user?.id &&
          t.status === 'PENDING' &&
          t.nodePosition === detail.value?.currentNode,
      )
    : undefined,
);
const labels: Record<string, string> = {
  name: '名称',
  quoteCode: '报价编号',
  contractCode: '合同编号',
  status: '提交时业务状态',
  currency: '币种',
  version: '内容版本',
  validUntil: '有效期',
  netAmount: '未税金额',
  taxAmount: '税额',
  totalAmount: '含税金额',
  amount: '合同金额',
  signDate: '签署日期',
  effectiveDate: '生效日',
  expiryDate: '到期日',
  archiveReference: '原件档案编号',
  description: '说明',
};
const AMOUNT_FIELDS = new Set(['amount', 'totalAmount', 'netAmount', 'taxAmount']);
const snapshotCurrency = computed(() => {
  const value = detail.value?.snapshot.currency;
  return typeof value === 'string' ? value : undefined;
});
function snapshotValue(key: string, value: unknown): string {
  if (key === 'status') return CRM_LABELS[String(value)] || String(value);
  if (AMOUNT_FIELDS.has(key)) return formatCurrency(value as string, snapshotCurrency.value);
  return String(value);
}
function diffValue(field: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (AMOUNT_FIELDS.has(field)) return formatCurrency(value as string, snapshotCurrency.value);
  return String(value);
}
const snapshotFields = computed(() =>
  Object.entries(labels)
    .filter(([key]) => detail.value?.snapshot[key] != null)
    .map(([key, label]) => ({
      label,
      value: snapshotValue(key, detail.value!.snapshot[key]),
    })),
);
const differences = computed(
  () =>
    (Array.isArray(detail.value?.snapshot.differences)
      ? detail.value?.snapshot.differences
      : []) as Array<{ field: string; before: unknown; after: unknown }>,
);
const quoteItems = computed(
  () =>
    (Array.isArray(detail.value?.snapshot.items) ? detail.value?.snapshot.items : []) as Array<
      Record<string, unknown>
    >,
);
const time = (s: string) => new Date(s).toLocaleString('zh-CN', { hour12: false });
let requestId = 0;
async function load() {
  const key = ++requestId;
  loading.value = true;
  error.value = '';
  detail.value = null;
  try {
    const data = await approvalsApi.detail(String(route.params.id));
    if (key === requestId) detail.value = data;
  } catch (e) {
    if (key === requestId)
      error.value = e instanceof ApiError ? e.message : '审批详情加载失败，请重试';
  } finally {
    if (key === requestId) loading.value = false;
  }
}
function open(value: 'approve' | 'reject' | 'withdraw') {
  action.value = value;
  dialog.value = true;
}
watch(() => route.params.id, load);
onMounted(load);
</script>
<template>
  <section class="doccrm-page crm-page approval-detail">
    <AppPageHeader title="审批详情" description="核对提交时的业务快照、审批意见和处理记录。" />
    <ErrorState v-if="error" :message="error" @retry="load" /><t-loading :loading="loading"
      ><template v-if="detail"
        ><t-card :title="detail.title"
          ><template #actions><ApprovalStatusTag :status="detail.status" /></template
          ><t-space break-line
            ><span
              >{{ approvalLabels[detail.businessType] }} · 模板 V{{ detail.templateVersion }}</span
            ><span>申请人：{{ detail.applicantName }}</span
            ><span>所属部门：{{ detail.applicantDepartment }}</span
            ><span>提交：{{ time(detail.createdAt) }}</span></t-space
          >
          <p>
            当前节点：{{
              detail.status === 'PENDING' ? detail.workflow[detail.currentNode]?.name : '已结束'
            }}
          </p>
          <t-space break-line
            ><t-button
              variant="outline"
              @click="
                router.push({
                  path: detail.businessType === 'quote' ? '/finance/quotes' : '/finance/contracts',
                  query: {
                    recordId:
                      detail.businessType === 'contract_amendment'
                        ? String(detail.snapshot.contractId)
                        : detail.businessId,
                  },
                })
              "
              >查看业务资料</t-button
            ><t-button
              v-if="detail.previousInstanceId"
              variant="text"
              @click="router.push('/approvals/detail/' + detail.previousInstanceId)"
              >查看原审批记录</t-button
            ><t-button
              v-if="myTask && auth.hasPermission('approval:approve')"
              @click="open('approve')"
              >同意</t-button
            ><t-button
              v-if="myTask && auth.hasPermission('approval:reject')"
              theme="danger"
              @click="open('reject')"
              >驳回</t-button
            ><t-button
              v-if="
                detail.status === 'PENDING' &&
                detail.applicantId === auth.user?.id &&
                auth.hasPermission('approval:withdraw')
              "
              variant="outline"
              @click="open('withdraw')"
              >撤回</t-button
            ><t-button variant="text" @click="load">刷新</t-button></t-space
          ></t-card
        ><t-card title="提交时业务快照"
          ><div class="approval-snapshot">
            <div v-for="field in snapshotFields" :key="field.label">
              <span>{{ field.label }}</span><strong>{{ field.value }}</strong>
            </div>
          </div>
          <template v-if="detail.businessType === 'contract_amendment'"
            ><p>
              原合同版本 V{{ detail.snapshot.baseVersion }} · 变更原因：{{ detail.snapshot.reason }}
            </p>
            <t-table
              row-key="field"
              :data="differences"
              :columns="[
                { colKey: 'field', title: '变更字段' },
                { colKey: 'before', title: '原内容' },
                { colKey: 'after', title: '拟变更内容' },
              ]"
              ><template #before="{ row }">{{ diffValue(row.field, row.before) }}</template
              ><template #after="{ row }">{{ diffValue(row.field, row.after) }}</template></t-table
          ></template>
          <div v-if="quoteItems.length" style="overflow-x: auto">
            <t-table
              :data="quoteItems"
              row-key="name"
              :columns="[
                { colKey: 'name', title: '项目', minWidth: 150 },
                { colKey: 'quantity', title: '数量', width: 90 },
                { colKey: 'unitPrice', title: '单价', width: 110 },
                { colKey: 'discountRate', title: '折扣 %', width: 100 },
                { colKey: 'taxRate', title: '税率 %', width: 100 },
                { colKey: 'totalAmount', title: '含税金额', width: 120 },
              ]"
              ><template #unitPrice="{ row }">{{
                formatCurrency(row.unitPrice as string, snapshotCurrency)
              }}</template
              ><template #totalAmount="{ row }">{{
                formatCurrency(row.totalAmount as string, snapshotCurrency)
              }}</template></t-table
            ></div></t-card
        ><t-card title="审批流程进度"
          ><div v-for="(node, index) in detail.workflow" :key="index" class="approval-node">
            <strong
              >{{ index + 1 }}. {{ node.name }} ·
              {{ node.rule === 'ANY' ? '任意一人同意' : '所有人同意' }}
              <t-tag
                v-if="detail.status === 'PENDING' && index === detail.currentNode"
                theme="warning"
                >当前节点</t-tag
              ></strong
            >
            <div v-for="u in node.users" :key="u.id" class="approval-person">
              {{ u.name
              }}<template
                v-for="task in detail.tasks.filter(
                  (t) => t.nodePosition === index && t.approverId === u.id,
                )"
                :key="task.id"
                ><ApprovalStatusTag :status="task.status" /><span
                  v-if="task.approverActive === false"
                  >用户已停用，请申请人撤回后重新发起</span
                ><span>{{ task.opinion }}</span
                ><time v-if="task.processedAt">{{ time(task.processedAt) }}</time></template
              ><span
                v-if="!detail.tasks.some((t) => t.nodePosition === index && t.approverId === u.id)"
                >{{ detail.status === 'PENDING' ? '尚未开始' : '未进入' }}</span
              >
            </div>
          </div></t-card
        ><t-card title="完整操作时间线"
          ><t-timeline mode="same"
            ><t-timeline-item v-for="event in detail.actions" :key="event.id"
              ><time class="approval-event-time">{{ time(event.createdAt) }}</time
              ><strong>{{ event.actorName }} · {{ approvalLabels[event.action] }}</strong>
              <p>
                {{ approvalLabels[event.beforeStatus] }} → {{ approvalLabels[event.afterStatus] }} ·
                {{ event.opinion || '无意见' }}
              </p></t-timeline-item
            ></t-timeline
          ></t-card
        ><ApprovalActionDialog
          v-model:visible="dialog"
          :id="detail.id"
          :action="action"
          :task-id="myTask?.id"
          @done="load" /></template
    ></t-loading>
  </section>
</template>
<style scoped>
.approval-event-time {
  display: block;
  color: var(--td-text-color-secondary);
  margin-bottom: 8px;
}
.approval-detail :deep(.t-card) {
  margin-bottom: 20px;
}
.approval-snapshot {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 18px;
  margin-bottom: 20px;
}
.approval-snapshot div {
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-wrap: anywhere;
}
.approval-snapshot span {
  color: var(--td-text-color-secondary);
}
.approval-node {
  padding: 18px 0;
  border-bottom: 1px solid var(--td-border-level-1-color);
}
.approval-person {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  padding: 12px 0;
}
.approval-person time {
  color: var(--td-text-color-secondary);
}

.approval-node {
  margin: 12px 0;
  padding: 18px;
  background: var(--crm-neutral-soft);
  border: 1px solid var(--td-border-level-1-color);
  border-radius: var(--crm-radius-control);
}
.approval-node > strong {
  line-height: 1.8;
}
.approval-snapshot {
  padding: 18px;
  background: var(--crm-neutral-soft);
  border-radius: var(--crm-radius-control);
  font-variant-numeric: tabular-nums;
}
</style>
