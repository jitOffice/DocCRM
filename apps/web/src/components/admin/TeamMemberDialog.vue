<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { MessagePlugin, type FormInstanceFunctions, type FormRules } from 'tdesign-vue-next';
import type { DepartmentNode, RoleListItem, UserDetail, UserSummary } from '@doccrm/shared';
import { adminUsersApi } from '@/services/admin';
import { useAuthStore } from '@/stores/auth';
const props = defineProps<{
  visible: boolean;
  member: UserSummary | null;
  departmentId: string;
  departments: DepartmentNode[];
  roles: RoleListItem[];
}>();
const emit = defineEmits<{ 'update:visible': [value: boolean]; changed: [] }>();
const auth = useAuthStore();
const saving = ref(false),
  loading = ref(false),
  detail = ref<UserDetail | null>(null);
const formRef = ref<FormInstanceFunctions>();
const form = reactive({
  username: '',
  displayName: '',
  email: '',
  phone: '',
  password: '',
  primaryDepartmentId: '',
  roleIds: [] as string[],
  status: 'ACTIVE' as 'ACTIVE' | 'DISABLED',
});
const assign = computed(() => auth.hasPermission('system:role:assign'));
const roleOptions = computed(() =>
  props.roles
    .filter(
      (r) =>
        r.status === 'ACTIVE' &&
        (auth.roles.some((a) => a.code === 'SYS_ADMIN') || auth.roles.some((a) => a.id === r.id)),
    )
    .map((r) => ({ label: r.name, value: r.id })),
);
const departmentOptions = computed(() =>
  props.departments
    .filter((d) => d.status === 'ACTIVE')
    .map((d) => ({ label: d.name, value: d.id })),
);
const rules: FormRules = {
  username: [
    { required: true, message: '请输入用户名', type: 'error' },
    {
      pattern: /^[a-zA-Z][a-zA-Z0-9._-]{2,63}$/,
      message: '用户名需以字母开头，长度 3 至 64 位',
      type: 'error',
    },
  ],
  displayName: [{ required: true, message: '请输入姓名', type: 'error' }],
  email: [
    { required: true, message: '请输入邮箱', type: 'error' },
    { email: true, message: '请输入有效邮箱', type: 'error' },
  ],
  primaryDepartmentId: [{ required: true, message: '请选择所属部门', type: 'error' }],
  password: [
    {
      validator: (value: unknown) =>
        !!props.member ||
        (typeof value === 'string' && [...value].length >= 12 && [...value].length <= 128),
      message: '初始密码长度为 12 至 128 位',
      type: 'error',
    },
  ],
};
let sequence = 0;
watch(
  () => props.visible,
  async (visible) => {
    const current = ++sequence;
    loading.value = false;
    if (!visible) {
      form.password = '';
      return;
    }
    detail.value = null;
    Object.assign(form, {
      username: '',
      displayName: '',
      email: '',
      phone: '',
      password: '',
      primaryDepartmentId: props.departmentId,
      roleIds: [],
      status: 'ACTIVE',
    });
    formRef.value?.clearValidate();
    if (!props.member) return;
    loading.value = true;
    try {
      const user = await adminUsersApi.get(props.member.id);
      if (current !== sequence) return;
      detail.value = user;
      Object.assign(form, {
        username: user.username,
        displayName: user.displayName,
        email: user.email,
        phone: user.phone ?? '',
        primaryDepartmentId: user.primaryDepartmentId ?? '',
        roleIds: user.roles.map((r) => r.id),
      });
    } catch {
      if (current === sequence) emit('update:visible', false);
    } finally {
      if (current === sequence) loading.value = false;
    }
  },
);
async function save() {
  if (
    saving.value ||
    loading.value ||
    (props.member && !detail.value) ||
    (await formRef.value?.validate()) !== true
  )
    return;
  saving.value = true;
  try {
    const payload = {
      username: form.username,
      displayName: form.displayName,
      email: form.email,
      phone: form.phone || null,
      primaryDepartmentId: form.primaryDepartmentId || null,
    };
    if (detail.value) {
      await adminUsersApi.update(detail.value.id, payload);
      // Match the established user-edit flow, and refresh even if role assignment fails.
      emit('changed');
      if (
        assign.value &&
        JSON.stringify([...form.roleIds].sort()) !==
          JSON.stringify(detail.value.roles.map((r) => r.id).sort())
      )
        await adminUsersApi.setRoles(detail.value.id, { roleIds: form.roleIds });
    } else {
      await adminUsersApi.create({
        ...payload,
        password: form.password,
        status: form.status,
        ...(assign.value ? { roleIds: form.roleIds } : {}),
      });
    }
    emit('changed');
    emit('update:visible', false);
    form.password = '';
    MessagePlugin.success(detail.value ? '成员信息已保存' : '成员已添加');
  } finally {
    saving.value = false;
  }
}
</script>
<template>
  <t-dialog
    :visible="visible"
    :header="member ? '编辑成员' : '添加成员'"
    width="560px"
    :close-on-overlay-click="false"
    :confirm-btn="{ content: '保存', loading: saving, disabled: loading }"
    @update:visible="(value: boolean) => !saving && emit('update:visible', value)"
    @confirm="save"
  >
    <t-loading :loading="loading">
      <t-form ref="formRef" :data="form" :rules="rules" label-width="90px">
        <t-form-item label="姓名" name="displayName"
          ><t-input v-model="form.displayName" :maxlength="100"
        /></t-form-item>
        <t-form-item label="用户名" name="username"
          ><t-input v-model="form.username" :maxlength="64"
        /></t-form-item>
        <t-form-item label="邮箱" name="email"
          ><t-input v-model="form.email" :maxlength="191"
        /></t-form-item>
        <t-form-item label="手机号" name="phone"
          ><t-input v-model="form.phone" :maxlength="32"
        /></t-form-item>
        <t-form-item v-if="!member" label="初始密码" name="password"
          ><t-input
            v-model="form.password"
            type="password"
            autocomplete="new-password"
            :maxlength="128"
            placeholder="12 至 128 位"
        /></t-form-item>
        <t-form-item label="所属部门" name="primaryDepartmentId"
          ><t-select v-model="form.primaryDepartmentId" :options="departmentOptions" filterable
        /></t-form-item>
        <t-form-item v-if="assign" label="角色"
          ><t-select v-model="form.roleIds" :options="roleOptions" multiple filterable
        /></t-form-item>
        <t-form-item v-if="!member" label="账号状态"
          ><t-select
            v-model="form.status"
            :options="[
              { value: 'ACTIVE', label: '启用' },
              { value: 'DISABLED', label: '停用' },
            ]"
        /></t-form-item>
      </t-form>
    </t-loading>
  </t-dialog>
</template>
