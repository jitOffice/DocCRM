<script setup lang="ts">
import { toUserMessage } from '@/utils/user-message';
import { onMounted, reactive, ref, watch } from 'vue';
import type { FinanceRecord } from '@doccrm/shared';
import { useAuthStore } from '@/stores/auth';
import { useRouter } from 'vue-router';
import { amendmentApi, type Amendment } from '@/services/closeout';
import { approvalsApi, approvalLabels, type ApprovalTemplate } from '@/services/approvals';
import FormDialog from './FormDialog.vue';
import { formatCurrency } from '@/utils/money';
const props = defineProps<{ record: FinanceRecord }>(),
  emit = defineEmits<{ changed: [] }>(),
  auth = useAuthStore(),
  router = useRouter();
const rows = ref<Amendment[]>([]),
  error = ref(''),
  busy = ref(false),
  visible = ref(false),
  editing = ref<Amendment | null>(null),
  templates = ref<ApprovalTemplate[]>([]),
  templateId = ref(''),
  review = ref<Amendment | null>(null),
  page = ref(1),
  total = ref(0);
const names: Record<string, string> = {
  name: '名称',
  amount: '金额',
  signDate: '签署日',
  effectiveDate: '生效日',
  expiryDate: '到期日',
  archiveReference: '档案编号',
  description: '说明',
};
const draft = reactive<Record<string, string>>({}),
  reason = ref('');
function formatDiff(field: string, value: unknown, snapshot: Record<string, unknown>): string {
  if (value === null || value === undefined || value === '') return '—';
  if (field === 'amount') {
    const currency = typeof snapshot.currency === 'string' ? snapshot.currency : props.record.currency;
    return formatCurrency(String(value), currency);
  }
  return String(value);
}
async function load() {
  try {
    const result = await amendmentApi.list(props.record.id, page.value);
    rows.value = result.items;
    total.value = result.total;
  } catch (e) {
    error.value = toUserMessage(e, '加载失败');
  }
}
function edit(row: Amendment | null = null) {
  editing.value = row;
  reason.value = row?.reason || '';
  for (const key of Object.keys(names))
    draft[key] = String(
      (row ? { ...row.originalSnapshot, ...row.proposed } : props.record)[
        key as keyof FinanceRecord
      ] ?? '',
    );
  error.value = '';
  visible.value = true;
}
async function save() {
  busy.value = true;
  try {
    const original = editing.value?.originalSnapshot || props.record;
    const proposed: Record<string, unknown> = {};
    for (const key of Object.keys(names)) {
      const value = draft[key] || null;
      if (String(original[key as keyof FinanceRecord] ?? '') !== draft[key]) proposed[key] = value;
    }
    await amendmentApi.save(
      props.record.id,
      {
        expectedVersion: editing.value?.version || props.record.version,
        reason: reason.value,
        proposed,
      },
      editing.value?.id,
    );
    visible.value = false;
    await load();
  } catch (e) {
    error.value = toUserMessage(e, '保存失败');
  } finally {
    busy.value = false;
  }
}
async function openReview(row: Amendment) {
  review.value = row;
  templateId.value = '';
  templates.value = [];
  try {
    templates.value = (
      await approvalsApi.templates({ businessType: 'contract_amendment', pageSize: 100 }, true)
    ).items;
  } catch (e) {
    error.value = toUserMessage(e, '模板加载失败');
  }
}
async function submit() {
  if (!review.value || !templateId.value) return;
  busy.value = true;
  try {
    const row = review.value;
    await approvalsApi.submit({
      businessType: 'contract_amendment',
      businessId: row.id,
      expectedVersion: row.version,
      templateId: templateId.value,
      ...(row.approvalInstanceId ? { previousInstanceId: row.approvalInstanceId } : {}),
    });
    review.value = null;
    await load();
  } catch (e) {
    error.value = toUserMessage(e, '提交失败');
  } finally {
    busy.value = false;
  }
}
async function apply(row: Amendment) {
  busy.value = true;
  try {
    await amendmentApi.apply(row);
    await load();
    emit('changed');
  } catch (e) {
    error.value = toUserMessage(e, '应用失败');
  } finally {
    busy.value = false;
  }
}
watch(
  () => props.record.id,
  () => {
    page.value = 1;
    load();
  },
);
onMounted(load);
</script>
<template>
  <section>
    <t-alert v-if="error" theme="error" :message="error" />
    <p>审批通过后，需有应用权限的人员确认应用；原合同及历史回款保留。</p>
    <t-button
      v-if="
        auth.hasPermission('crm:contract:amend') &&
        ['SIGNED', 'COMPLETED'].includes(record.status || '')
      "
      @click="edit()"
      >发起合同变更</t-button
    >
    <article v-for="row in rows" :key="row.id" class="amendment">
      <strong>{{ row.reason }}</strong>
      <p>
        原合同 V{{ row.baseVersion }} · 申请 V{{ row.version }} ·
        {{ approvalLabels[row.approvalStatus] }}
      </p>
      <t-table
        row-key="field"
        :data="row.differences"
        :columns="[
          { colKey: 'field', title: '字段' },
          { colKey: 'before', title: '变更前' },
          { colKey: 'after', title: '变更后' },
        ]"
        ><template #field="{ row: diff }">{{ names[diff.field] || diff.field }}</template
        ><template #before="{ row: diff }">{{
          formatDiff(diff.field, diff.before, row.originalSnapshot)
        }}</template
        ><template #after="{ row: diff }">{{
          formatDiff(diff.field, diff.after, row.originalSnapshot)
        }}</template></t-table
      >
      <p v-if="row.appliedAt">
        已应用为合同 V{{ row.appliedVersion }} · {{ row.appliedAt }} · 操作人 {{ row.appliedBy }}
      </p>
      <t-space break-line
        ><t-button
          v-if="
            auth.hasPermission('crm:contract:amend') &&
            row.applicantId === auth.user?.id &&
            ['DRAFT', 'REJECTED', 'WITHDRAWN'].includes(row.approvalStatus)
          "
          variant="text"
          @click="edit(row)"
          >编辑草稿</t-button
        ><t-button
          v-if="
            auth.hasPermission('approval:submit') &&
            row.applicantId === auth.user?.id &&
            ['DRAFT', 'REJECTED', 'WITHDRAWN'].includes(row.approvalStatus)
          "
          variant="text"
          @click="openReview(row)"
          >提交审批</t-button
        ><t-button
          v-if="row.approvalInstanceId && auth.hasPermission('approval:detail:read')"
          variant="text"
          @click="router.push('/approvals/detail/' + row.approvalInstanceId)"
          >审批详情 / 撤回</t-button
        ><t-popconfirm
          v-if="
            row.approvalStatus === 'APPROVED' &&
            !row.appliedAt &&
            auth.hasPermission('crm:contract:apply-amendment')
          "
          content="确认将已批准内容应用至正式合同？"
          @confirm="apply(row)"
          ><t-button :loading="busy">正式应用变更</t-button></t-popconfirm
        ></t-space
      >
    </article>
    <p v-if="!rows.length">暂无合同变更申请。</p>
    <t-pagination
      v-model="page"
      :total="total"
      :page-size="20"
      :show-page-size="false"
      @current-change="load"
    />
    <FormDialog v-model:visible="visible" title="合同变更草稿" :busy="busy" @confirm="save"
      ><t-alert v-if="error" theme="error" :message="error" /><t-form label-align="top"
        ><t-form-item v-for="(label, key) in names" :key="key" :label="label"
          ><t-input
            v-model="draft[key]"
            :placeholder="key.endsWith('Date') ? 'YYYY-MM-DD' : ''" /></t-form-item
        ><t-form-item label="变更原因（必填）"
          ><t-textarea v-model="reason" :maxlength="2000" /></t-form-item></t-form
    ></FormDialog>
    <t-dialog
      :visible="!!review"
      header="提交变更审批"
      :confirm-btn="{ content: '提交审批', loading: busy }"
      @close="review = null"
      @confirm="submit"
      ><t-alert v-if="error" theme="error" :message="error" /><t-select
        v-model="templateId"
        :options="templates.map((t) => ({ value: t.id, label: t.name }))"
        placeholder="选择已发布的合同变更审批模板"
      />
      <p v-if="!templates.length">请联系管理员配置并发布合同变更审批模板。</p></t-dialog
    >
  </section>
</template>
<style scoped>
.amendment {
  padding: 20px 0;
  border-bottom: 1px solid var(--td-component-border);
}
p {
  line-height: 1.8;
  overflow-wrap: anywhere;
}
</style>
