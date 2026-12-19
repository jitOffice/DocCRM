<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { MessagePlugin } from 'tdesign-vue-next';
import type { FinanceRecord } from '@doccrm/shared';
import { approvalsApi, type ApprovalTemplate } from '@/services/approvals';
import { ApiError } from '@/services/http';
import FormDialog from './FormDialog.vue';
const visible = defineModel<boolean>('visible'),
  props = defineProps<{ businessType: 'quote' | 'contract'; record: FinanceRecord }>(),
  emit = defineEmits<{ done: [] }>(),
  router = useRouter();
const templates = ref<ApprovalTemplate[]>([]),
  templateId = ref(''),
  busy = ref(false),
  loading = ref(false),
  error = ref('');
watch(visible, async (value) => {
  if (!value) return;
  templateId.value = '';
  error.value = '';
  loading.value = true;
  try {
    templates.value = (
      await approvalsApi.templates({ businessType: props.businessType, pageSize: 100 }, true)
    ).items;
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '审批模板加载失败';
  } finally {
    loading.value = false;
  }
});
async function submit() {
  if (busy.value) return;
  if (!templateId.value) {
    error.value = '请选择审批模板';
    return;
  }
  busy.value = true;
  try {
    const result = await approvalsApi.submit({
      businessType: props.businessType,
      businessId: props.record.id,
      expectedVersion: props.record.version,
      templateId: templateId.value,
      ...(props.record.approvalInstanceId
        ? { previousInstanceId: props.record.approvalInstanceId }
        : {}),
    });
    visible.value = false;
    MessagePlugin.success('审批已提交');
    emit('done');
    await router.push('/approvals/detail/' + result.id);
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '提交失败，请重试';
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <FormDialog
    v-model:visible="visible"
    title="发起业务审批"
    confirm-text="提交审批"
    :busy="busy"
    width="min(600px, 94vw)"
    @confirm="submit"
    ><t-alert v-if="error" theme="error" :message="error" />
    <p>{{ record.name }} · 内容 V{{ record.version }}</p>
    <p>提交后将保存当前业务快照，审批期间需先撤回才能修改资料。</p>
    <t-select
      v-model="templateId"
      :loading="loading"
      :options="templates.map((t) => ({ value: t.id, label: t.name + ' · V' + t.version }))"
      placeholder="请选择已发布的审批模板"
    /><t-alert
      v-if="!loading && !templates.length"
      theme="info"
      message="暂无可用审批模板，请联系管理员配置并发布。"
    />
    <div
      v-for="(node, i) in templates.find((t) => t.id === templateId)?.nodes || []"
      :key="i"
      style="padding-top: 12px"
    >
      {{ i + 1 }}. {{ node.name }} · {{ node.rule === 'ANY' ? '任意一人同意' : '所有人同意' }}
    </div></FormDialog
  >
</template>
