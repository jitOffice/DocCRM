<script setup lang="ts">
import { ref, watch } from 'vue';
import { MessagePlugin } from 'tdesign-vue-next';
import { approvalsApi } from '@/services/approvals';
import { ApiError } from '@/services/http';
import FormDialog from './FormDialog.vue';
const visible = defineModel<boolean>('visible');
const props = defineProps<{
  id: string;
  action: 'approve' | 'reject' | 'withdraw';
  taskId?: string;
}>();
const emit = defineEmits<{ done: [] }>();
const opinion = ref(''),
  busy = ref(false),
  error = ref('');
watch(visible, () => {
  opinion.value = '';
  error.value = '';
});
async function confirm() {
  if (busy.value) return;
  if (props.action !== 'approve' && !opinion.value.trim()) {
    error.value = '请填写原因';
    return;
  }
  busy.value = true;
  try {
    await approvalsApi.act(props.id, props.action, opinion.value, props.taskId);
    visible.value = false;
    MessagePlugin.success('审批操作已保存');
    emit('done');
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '操作失败，请稍后重试';
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <FormDialog
    v-model:visible="visible"
    :title="{ approve: '同意审批', reject: '驳回审批', withdraw: '撤回审批' }[action]"
    :busy="busy"
    confirm-text="确认操作"
    width="min(520px, 94vw)"
    @confirm="confirm"
    ><t-alert v-if="error" theme="error" :message="error" /><t-form label-align="top"
      ><t-form-item :label="action === 'approve' ? '处理意见（可选）' : '原因（必填）'"
        ><t-textarea
          v-model="opinion"
          :maxlength="2000"
          placeholder="请输入审批意见" /></t-form-item></t-form
  ></FormDialog>
</template>
