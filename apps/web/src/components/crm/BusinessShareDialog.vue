<script setup lang="ts">
import { toUserMessage } from '@/utils/user-message';
import { ref, watch } from 'vue';
import { MessagePlugin } from 'tdesign-vue-next';
import type { PaginatedData } from '@doccrm/shared';
import { apiGet, apiPost, apiDelete } from '@/services/http';
import FormDialog from './FormDialog.vue';
import RemoteRecordSelect from './RemoteRecordSelect.vue';
const visible = defineModel<boolean>('visible');
const props = defineProps<{ resource: string; path: string; recordId: string; name: string }>();
type ShareRow = {
  id: string;
  granteeId: string;
  granteeName?: string | null;
  granteeStatus?: string | null;
  action: string;
  grantedByName?: string | null;
  expiresAt: string | null;
  expired?: boolean;
};
const users = ref<Array<{ label: string; value: string }>>([]),
  userId = ref(''),
  action = ref('read'),
  expiresAt = ref(''),
  busy = ref(false),
  error = ref('');
const shares = ref<ShareRow[]>([]);
async function loadCollaborators(q: string, page: number) {
  try {
    const data = await apiGet<PaginatedData<{ id: string; name: string }>>('/crm/collaborators', {
      params: { resource: props.resource, q: q || undefined, page, pageSize: 20 },
    });
    const items = data.items.map((r) => ({ label: r.name, value: r.id }));
    users.value = [
      ...new Map([...users.value, ...items].map((user) => [user.value, user])).values(),
    ];
    return { items, total: data.total };
  } catch (e) {
    error.value = toUserMessage(e, '加载员工失败');
    return { items: [], total: 0 };
  }
}
async function load() {
  shares.value = await apiGet<ShareRow[]>('/' + props.path + '/' + props.recordId + '/shares');
}
function granteeName(share: ShareRow) {
  return (
    share.granteeName ||
    users.value.find((user) => user.value === share.granteeId)?.label ||
    '已移除员工'
  );
}
function permissionName(share: ShareRow) {
  return share.action === 'update' ? '可编辑' : '仅查看';
}
function expiryName(share: ShareRow) {
  return share.expiresAt ? new Date(share.expiresAt).toLocaleString('zh-CN') : '长期有效';
}
function shareState(share: ShareRow): {
  text: string;
  theme: 'success' | 'warning' | 'default';
} {
  if (share.granteeStatus && share.granteeStatus !== 'ACTIVE')
    return { text: '对方账号已停用', theme: 'default' };
  if (share.expired) return { text: '已过期', theme: 'warning' };
  return { text: '有效', theme: 'success' };
}
watch(visible, async (open) => {
  if (open) {
    userId.value = '';
    action.value = 'read';
    expiresAt.value = '';
    error.value = '';
    users.value = [];
    try {
      await load();
    } catch (e) {
      error.value = toUserMessage(e, '加载共享失败');
    }
  }
});
async function save() {
  if (!userId.value) {
    error.value = '请选择员工';
    return;
  }
  busy.value = true;
  try {
    await apiPost('/' + props.path + '/' + props.recordId + '/shares', {
      userId: userId.value,
      action: action.value,
      ...(expiresAt.value
        ? { expiresAt: new Date(expiresAt.value.replace(' ', 'T')).toISOString() }
        : {}),
    });
    await load();
    await MessagePlugin.success('共享权限已保存');
  } catch (e) {
    error.value = toUserMessage(e, '保存失败');
  } finally {
    busy.value = false;
  }
}
async function revoke(id: string) {
  busy.value = true;
  try {
    await apiDelete('/' + props.path + '/' + props.recordId + '/shares/' + id);
    await load();
    await MessagePlugin.success('共享已撤销');
  } catch (e) {
    error.value = toUserMessage(e, '撤销失败');
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <FormDialog
    v-model:visible="visible"
    :title="'共享 · ' + name"
    :busy="busy"
    confirm-text="保存共享"
    @confirm="save"
  >
    <t-alert
      theme="info"
      message="共享仅开放当前业务记录，接收人仍需具备对应模块的查看权限；关联客户、联系人等其他资料不会自动开放。"
    />
    <ul class="share-hints">
      <li>仅查看不会授予编辑、删除或审批权限；可编辑也仅限当前记录。</li>
      <li>如需查看关联客户或其他业务记录，请分别授予对应记录的共享权限。</li>
      <li>共享到期或被撤销后，对方将立即无法访问这条记录。</li>
    </ul>
    <t-alert v-if="error" theme="error" :message="error" />
    <t-form label-align="top" class="finance-share-form"
      ><t-form-item label="共享给员工" name="userId"
        ><RemoteRecordSelect
          v-model="userId"
          scope-key="share-collaborators"
          :load-page="loadCollaborators"
          placeholder="搜索员工"
      /></t-form-item>
      <t-form-item label="权限"
        ><t-radio-group
          v-model="action"
          :options="[
            { label: '仅查看', value: 'read' },
            { label: '可编辑', value: 'update' },
          ]"
      /></t-form-item>
      <t-form-item label="到期时间（留空长期有效）"
        ><t-date-picker
          v-model="expiresAt"
          enable-time-picker
          allow-input
          value-type="YYYY-MM-DD HH:mm:ss"
          clearable /></t-form-item
    ></t-form>
    <h4>已共享给</h4>
    <div v-for="share in shares" :key="share.id" class="share-row">
      <div class="share-row__info">
        <strong>{{ granteeName(share) }}</strong>
        <t-tag size="small" variant="light">{{ permissionName(share) }}</t-tag>
        <t-tag size="small" variant="light" :theme="shareState(share).theme">{{
          shareState(share).text
        }}</t-tag>
      </div>
      <span class="doccrm-text-secondary"
        >有效期：{{ expiryName(share)
        }}<template v-if="share.grantedByName"> · 由 {{ share.grantedByName }} 共享</template></span
      >
      <t-button
        size="small"
        variant="text"
        theme="danger"
        :disabled="busy"
        @click="revoke(share.id)"
        >撤销</t-button
      >
    </div>
    <p v-if="!shares.length" class="doccrm-text-secondary">尚未共享</p>
  </FormDialog>
</template>
<style scoped>
.finance-share-form {
  margin-top: 20px;
}
.share-hints {
  margin: 8px 0 0;
  padding-left: 20px;
  color: var(--td-text-color-secondary, #666);
  font-size: 13px;
  line-height: 1.8;
}
.share-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 0;
  border-bottom: 1px solid var(--td-component-stroke, #e7e7e7);
}
.share-row__info {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
</style>
