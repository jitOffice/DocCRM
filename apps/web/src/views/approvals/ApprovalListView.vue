<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { approvalsApi, approvalLabels, type ApprovalRecord } from '@/services/approvals';
import { ApiError } from '@/services/http';
import { useAuthStore } from '@/stores/auth';
import ApprovalStatusTag from '@/components/crm/ApprovalStatusTag.vue';
import ApprovalActionDialog from '@/components/crm/ApprovalActionDialog.vue';
import DataTable from '@/components/crm/DataTable.vue';
import PageToolbar from '@/components/crm/PageToolbar.vue';
import ErrorState from '@/components/crm/ErrorState.vue';
import EmptyState from '@/components/crm/EmptyState.vue';
const props = defineProps<{ kind: 'inbox' | 'initiated' | 'processed' }>(),
  auth = useAuthStore(),
  router = useRouter();
const rows = ref<ApprovalRecord[]>([]),
  loading = ref(false),
  error = ref(''),
  total = ref(0),
  page = ref(1),
  businessType = ref(''),
  selected = ref<ApprovalRecord | null>(null),
  action = ref<'approve' | 'reject' | 'withdraw'>('approve'),
  dialog = ref(false);
const columns = [
  { colKey: 'title', title: '审批标题', minWidth: 220 },
  { colKey: 'businessType', title: '业务类型', width: 95 },
  { colKey: 'applicantName', title: '申请人', width: 150 },
  { colKey: 'applicantDepartment', title: '所属部门', width: 180 },
  { colKey: 'status', title: '状态', width: 105 },
  { colKey: 'current', title: '当前节点 / 审批人', minWidth: 180 },
  { colKey: 'createdAt', title: '提交时间', width: 170 },
  { colKey: 'updatedAt', title: '最近处理时间', width: 170 },
  { colKey: 'opinion', title: '我的处理意见 / 时间', minWidth: 200 },
  { colKey: 'actions', title: '操作', width: 210, fixed: 'right' },
];
const time = (s: string) => new Date(s).toLocaleString('zh-CN', { hour12: false });
const processedTasks = (row: ApprovalRecord) =>
  row.myTasks?.filter((t) => ['APPROVED', 'REJECTED'].includes(t.status)) ?? [];
let requestId = 0;
async function load() {
  const key = ++requestId;
  loading.value = true;
  error.value = '';
  try {
    const d = await approvalsApi.list(props.kind, {
      page: page.value,
      pageSize: 20,
      ...(businessType.value ? { businessType: businessType.value } : {}),
    });
    if (key !== requestId) return;
    rows.value = d.items;
    total.value = d.total;
  } catch (e) {
    if (key === requestId)
      error.value = e instanceof ApiError ? e.message : '审批列表加载失败，请重试';
  } finally {
    if (key === requestId) loading.value = false;
  }
}
function open(row: ApprovalRecord, value: 'approve' | 'reject' | 'withdraw') {
  selected.value = row;
  action.value = value;
  dialog.value = true;
}
watch(
  () => props.kind,
  () => {
    page.value = 1;
    void load();
  },
);
onMounted(load);
</script>
<template>
  <section class="doccrm-page crm-page">
    <AppPageHeader
      :title="{ inbox: '我的待审批', initiated: '我发起的', processed: '我已处理的' }[kind]"
      description="查看审批进度、核对业务资料，并按授权处理申请。"
    />
    <div class="crm-panel">
      <PageToolbar>
        <t-tag>{{ total }} 条{{ kind === 'inbox' ? '待处理' : '' }}</t-tag
        ><t-select
          v-model="businessType"
          style="width: 160px"
          clearable
          placeholder="全部业务类型"
          :options="[
            { value: 'quote', label: '报价' },
            { value: 'contract', label: '合同' },
          ]"
          @change="
            page = 1;
            load();
          "
        /><template #actions
          ><t-button variant="outline" @click="load">刷新</t-button></template
        ></PageToolbar
      ><ErrorState v-if="error" :message="error" @retry="load" /><DataTable
        v-else
        :data="rows"
        :columns="columns"
        :loading="loading"
        ><template #title="{ row }"
          ><t-link @click="router.push('/approvals/detail/' + row.id)">{{
            row.title
          }}</t-link></template
        ><template #businessType="{ row }">{{ approvalLabels[row.businessType] }}</template
        ><template #applicantName="{ row }"
          ><span class="approval-list__single-line" :title="row.applicantName || '-'">{{
            row.applicantName || '-'
          }}</span></template
        >
        <template #applicantDepartment="{ row }"
          ><span class="approval-list__single-line" :title="row.applicantDepartment || '-'">{{
            row.applicantDepartment || '-'
          }}</span></template
        >
        ><template #status="{ row }"><ApprovalStatusTag :status="row.status" /></template
        ><template #current="{ row }"
          >{{ row.currentNodeName }}
          <p>{{ row.currentApprovers.join('、') || '—' }}</p></template
        ><template #createdAt="{ row }">{{ time(row.createdAt) }}</template
        ><template #updatedAt="{ row }">{{ time(row.updatedAt) }}</template
        ><template #opinion="{ row }"
          ><div v-for="task in processedTasks(row)" :key="task.id">
            {{ approvalLabels[task.status] }} · {{ task.opinion || '无意见' }}
            <p>{{ task.processedAt ? time(task.processedAt) : '—' }}</p>
          </div></template
        ><template #actions="{ row }"
          ><t-space size="small"
            ><t-link @click="router.push('/approvals/detail/' + row.id)">详情</t-link
            ><template v-if="kind === 'inbox'"
              ><t-link v-if="auth.hasPermission('approval:approve')" @click="open(row, 'approve')"
                >同意</t-link
              ><t-link
                v-if="auth.hasPermission('approval:reject')"
                theme="danger"
                @click="open(row, 'reject')"
                >驳回</t-link
              ></template
            ><t-link
              v-if="
                kind === 'initiated' &&
                row.status === 'PENDING' &&
                auth.hasPermission('approval:withdraw')
              "
              @click="open(row, 'withdraw')"
              >撤回</t-link
            ></t-space
          ></template
        ><template #empty
          ><EmptyState
            title="暂无审批记录"
            description="提交或分配的业务审批将在这里显示。" /></template></DataTable
      ><t-pagination
        v-model="page"
        :page-size="20"
        :total="total"
        :show-page-size="false"
        @change="load"
      />
    </div>
    <ApprovalActionDialog
      v-if="selected"
      v-model:visible="dialog"
      :id="selected.id"
      :action="action"
      :task-id="selected.myTasks?.find((t) => t.status === 'PENDING')?.id"
      @done="load"
    />
  </section>
</template>

<style scoped>
.approval-list__single-line {
  display: block;
  width: 100%;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
:deep(.t-pagination) {
  padding: 18px 22px;
  border-top: 1px solid var(--td-border-level-1-color);
}
:deep(.t-table td:first-child .t-link) {
  font-weight: 600;
}
@media (max-width: 600px) {
  :deep(.t-pagination) {
    padding: 16px;
  }
}
</style>
