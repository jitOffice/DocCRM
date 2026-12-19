<script setup lang="ts">
import { toUserMessage } from '@/utils/user-message';
import { ref, watch, onMounted } from 'vue';
import { apiGet, apiPost } from '@/services/http';
import { useAuthStore } from '@/stores/auth';
import type { SuccessPlan } from '@/services/customer-success';
import FormDialog from './FormDialog.vue';
const props = defineProps<{ plan: SuccessPlan }>(),
  emit = defineEmits<{ changed: [] }>(),
  auth = useAuthStore();
const issues = ref<string[]>([]),
  canRepair = ref(false),
  visible = ref(false),
  reason = ref(''),
  busy = ref(false),
  error = ref('');
let generation = 0;
async function load() {
  const id = ++generation;
  try {
    const result = await apiGet<{ issues: string[]; canRepair: boolean }>(
      '/customer-success/plans/' + props.plan.id + '/link-issues',
    );
    if (id === generation) {
      issues.value = result.issues;
      canRepair.value = result.canRepair;
    }
  } catch (e) {
    error.value = toUserMessage(e, '关联核查失败');
  }
}
async function repair() {
  busy.value = true;
  try {
    await apiPost('/customer-success/plans/' + props.plan.id + '/repair-links', {
      expectedVersion: props.plan.version,
      reason: reason.value,
    });
    visible.value = false;
    emit('changed');
  } catch (e) {
    error.value = toUserMessage(e, '修复失败');
  } finally {
    busy.value = false;
  }
}
watch(() => [props.plan.id, props.plan.version], load);
onMounted(load);
</script>
<template>
  <section>
    <t-alert v-for="issue in issues" :key="issue" theme="warning" :message="issue" /><t-alert
      v-if="error"
      theme="error"
      :message="error"
    /><t-button
      v-if="
        canRepair &&
        auth.hasPermission('ops:success:update') &&
        auth.hasPermission('ops:ticket:update')
      "
      variant="outline"
      @click="
        reason = '';
        visible = true;
      "
      >按工单当前归属修复关联</t-button
    ><FormDialog
      v-model:visible="visible"
      title="受控修复客户成功关联"
      :busy="busy"
      @confirm="repair"
      ><p>
        系统重新校验工单及父业务权限，按当前真实客户、合同校正计划；不会改写工单、财务或达成状态。
      </p>
      <t-form-item label="修复依据（必填）"
        ><t-textarea v-model="reason" :maxlength="2000" /></t-form-item
      ><t-alert v-if="error" theme="error" :message="error"
    /></FormDialog>
  </section>
</template>
