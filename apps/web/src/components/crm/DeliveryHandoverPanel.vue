<script setup lang="ts">
import { toUserMessage } from '@/utils/user-message';
import { computed, onMounted, ref, watch } from 'vue';
import { useAuthStore } from '@/stores/auth';
import { apiGet, apiPost } from '@/services/http';
import type { DeliveryProject } from '@/services/delivery';
import RemoteRecordSelect from './RemoteRecordSelect.vue';
import FormDialog from './FormDialog.vue';
import { formatDisplayDateTime } from '@/utils/display';
interface Person {
  ownerId: string;
  name: string;
  departmentId: string;
  departmentName: string;
  teamId: string | null;
}
interface Handover {
  id: string;
  actorId: string;
  reason: string;
  createdAt: string;
  previousOwner: Person;
  nextOwner: Person;
  notifications: Array<{ recipientId: string; status: string }>;
}
const props = defineProps<{ project: DeliveryProject }>(),
  emit = defineEmits<{ changed: [] }>(),
  auth = useAuthStore();
const items = ref<Handover[]>([]),
  candidateKey = ref(''),
  candidates = ref<Array<Person & { key: string; teamName?: string }>>([]),
  reason = ref(''),
  error = ref(''),
  visible = ref(false),
  busy = ref(false);
const chosen = computed(() => candidates.value.find((c) => c.key === candidateKey.value));
function recordedNotifications(row: Handover) {
  return row.notifications.filter((notice) => notice.status === 'RECORDED').length;
}
async function candidatePage(q: string, page: number) {
  const result = await apiGet<{
    items: Array<Person & { key: string; teamName?: string }>;
    total: number;
  }>('/delivery/projects/' + props.project.id + '/assignees', {
    params: { q: q || undefined, page, pageSize: 20 },
  });
  const map = new Map(candidates.value.map((c) => [c.key, c]));
  for (const c of result.items) map.set(c.key, c);
  candidates.value = [...map.values()];
  return {
    items: result.items.map((c) => ({
      value: c.key,
      label: [c.name, c.departmentName, c.teamName].filter(Boolean).join(' · '),
    })),
    total: result.total,
  };
}
async function load() {
  try {
    items.value = (
      await apiGet<{ items: Handover[] }>('/delivery/projects/' + props.project.id + '/handovers')
    ).items;
  } catch (e) {
    error.value = toUserMessage(e, '交接历史加载失败');
  }
}
function start() {
  candidateKey.value = '';
  candidates.value = [];
  reason.value = '';
  error.value = '';
  visible.value = true;
}
async function save() {
  busy.value = true;
  try {
    if (!chosen.value) throw new Error('请选择合法接收人及目标部门/团队');
    await apiPost('/delivery/projects/' + props.project.id + '/reassign', {
      ownerId: chosen.value.ownerId,
      ...(chosen.value.teamId ? { teamId: chosen.value.teamId } : {}),
      departmentId: chosen.value.departmentId,
      reason: reason.value,
      expectedVersion: props.project.version,
    });
    visible.value = false;
    await load();
    emit('changed');
  } catch (e) {
    error.value = toUserMessage(e, '改派失败');
  } finally {
    busy.value = false;
  }
}
watch(() => props.project.id, load);
onMounted(load);
</script>
<template>
  <section>
    <t-alert v-if="error" theme="error" :message="error" /><t-button
      v-if="
        auth.hasPermission('ops:delivery:reassign') &&
        !['ACCEPTED', 'CANCELLED'].includes(project.status)
      "
      variant="outline"
      @click="start"
      >改派负责人</t-button
    ><t-collapse
      ><t-collapse-panel value="handover" :header="'交接历史（' + items.length + '）'"
        ><article v-for="row in items" :key="row.id">
          <p>
            {{ row.previousOwner.name }} / {{ row.previousOwner.departmentName || '未设置部门' }} →
            {{ row.nextOwner.name }} / {{ row.nextOwner.departmentName }}
          </p>
          <p>{{ row.reason }} · {{ formatDisplayDateTime(row.createdAt) }} · 负责人交接已记录</p>
          <p>站内通知：已登记 {{ recordedNotifications(row) }} / {{ row.notifications.length }} 条</p>
          <p v-for="notice in row.notifications" :key="notice.recipientId">
            {{ notice.status === 'RECORDED' ? '通知已登记' : '通知状态待确认' }}

          </p>
        </article></t-collapse-panel
      ></t-collapse
    ><FormDialog v-model:visible="visible" title="交付负责人改派" :busy="busy" @confirm="save"
      ><t-alert v-if="error" theme="error" :message="error" />
      <p>
        仅列出当前可改派归属内、具备项目及父合同访问权限的启用用户；跨部门须先配置数据授权。任务负责人保留。
      </p>
      <t-form label-align="top"
        ><t-form-item label="目标部门、负责人及团队"
          ><RemoteRecordSelect
            v-if="visible"
            v-model="candidateKey"
            :scope-key="project.id"
            :load-page="candidatePage"
            placeholder="搜索负责人、部门或团队" /></t-form-item
        ><t-form-item label="改派原因"
          ><t-textarea v-model="reason" :maxlength="2000" /></t-form-item></t-form
    ></FormDialog>
  </section>
</template>
<style scoped>
section {
  margin: 16px 0;
}
article {
  padding: 12px 0;
}
p {
  line-height: 1.8;
  overflow-wrap: anywhere;
}
</style>
