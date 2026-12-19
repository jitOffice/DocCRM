<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import {
  DialogPlugin,
  MessagePlugin,
  type FormInstanceFunctions,
  type FormRules,
} from 'tdesign-vue-next';
import { AddIcon, RefreshIcon, SearchIcon } from 'tdesign-icons-vue-next';
import type {
  DepartmentSummary,
  RegistrationHistoryItem,
  RoleListItem,
  UserDetail,
  UserSummary,
} from '@doccrm/shared';
import { adminDepartmentsApi, adminRolesApi, adminUsersApi } from '@/services/admin';
import { useAuthStore } from '@/stores/auth';
import { departmentTypeLabels, formatDateTime, userStatusLabels } from '@/utils/format';
import { toUserMessage } from '@/utils/user-message';

const authStore = useAuthStore();
const loading = ref(false);
const canCreate = computed(() => authStore.hasPermission('system:user:create'));
const canUpdate = computed(() => authStore.hasPermission('system:user:update'));
const canDisable = computed(() => authStore.hasPermission('system:user:disable'));
const canAssignRoles = computed(() => authStore.hasPermission('system:role:assign'));
const canResetPassword = computed(
  () =>
    authStore.roles.some((role) => role.code === 'SYS_ADMIN') &&
    authStore.hasPermission('system:user:reset-password'),
);
const passwordDialogVisible = ref(false);
const passwordTarget = ref<UserSummary | null>(null);
const passwordSubmitting = ref(false);
const passwordForm = reactive({ newPassword: '', confirmPassword: '' });
const passwordError = computed(() => {
  const length = [...passwordForm.newPassword].length;
  return length >= 12 && length <= 128 ? '' : '新密码长度必须为 12 至 128 位';
});
const passwordMismatch = computed(() => passwordForm.newPassword !== passwordForm.confirmPassword);

function closePasswordDialog(): void {
  if (passwordSubmitting.value) return;
  passwordDialogVisible.value = false;
  passwordTarget.value = null;
  passwordForm.newPassword = '';
  passwordForm.confirmPassword = '';
}

function openPasswordDialog(user: UserSummary): void {
  if (!canResetPassword.value || passwordSubmitting.value) return;
  closePasswordDialog();
  passwordTarget.value = user;
  passwordDialogVisible.value = true;
}

async function submitPasswordReset(): Promise<void> {
  if (!canResetPassword.value || !passwordTarget.value || passwordSubmitting.value) return;
  if (passwordError.value || passwordMismatch.value) {
    MessagePlugin.warning(passwordError.value || '两次输入的新密码不一致');
    return;
  }
  passwordSubmitting.value = true;
  try {
    await adminUsersApi.resetPassword(passwordTarget.value.id, {
      newPassword: passwordForm.newPassword,
    });
    passwordSubmitting.value = false;
    closePasswordDialog();
    MessagePlugin.success('密码重置成功，该用户需使用新密码重新登录');
    await load();
  } catch {
    // Never echo an exception or submitted password into the page.
    MessagePlugin.error('密码重置未完成，请稍后重试；若仍失败，请联系管理员核查会话撤销状态');
  } finally {
    passwordSubmitting.value = false;
    passwordForm.newPassword = '';
    passwordForm.confirmPassword = '';
  }
}
const users = ref<UserSummary[]>([]);
const departments = ref<DepartmentSummary[]>([]);
const roles = ref<RoleListItem[]>([]);
const pagination = reactive({ page: 1, pageSize: 20, total: 0 });
const filters = reactive({
  q: '',
  status: '',
  departmentId: '',
  roleId: '',
});

const userDialogVisible = ref(false);
const editingUser = ref<UserDetail | null>(null);
const submitting = ref(false);
const formRef = ref<FormInstanceFunctions>();
const userForm = reactive({
  username: '',
  displayName: '',
  email: '',
  phone: '',
  password: '',
  primaryDepartmentId: '',
  roleIds: [] as string[],
});

const roleDialogVisible = ref(false);
const roleTarget = ref<UserSummary | null>(null);
const roleSelection = ref<string[]>([]);
const roleSubmitting = ref(false);
const pendingRegistrationCount = ref(0);
const registrationReviewVisible = ref(false);
const registrationReviewTarget = ref<UserDetail | null>(null);
const registrationReviewForm = reactive({ primaryDepartmentId: '', roleIds: [] as string[] });
const registrationReviewSubmitting = ref(false);
const registrationHistory = ref<RegistrationHistoryItem[]>([]);
const historyLoading = ref(false);
const historyVisible = ref(false);
const historyTarget = ref<UserSummary | null>(null);
const rejectDialogVisible = ref(false);
const rejectTarget = ref<UserSummary | null>(null);
const rejectReason = ref('');
const rejectSubmitting = ref(false);
const registrationHistoryLabels: Record<RegistrationHistoryItem['action'], string> = {
  SUBMITTED: '提交注册申请',
  RESUBMITTED: '重新提交注册申请',
  APPROVED: '审核通过',
  REJECTED: '审核拒绝',
};
const canReviewRegistration = computed(
  () =>
    authStore.roles.some((role) => role.code === 'SYS_ADMIN') &&
    canDisable.value &&
    canUpdate.value &&
    canAssignRoles.value &&
    authStore.hasPermission('system:department:read') &&
    authStore.hasPermission('system:role:read'),
);

const departmentOptions = computed(() =>
  departments.value.map((department) => ({
    value: department.id,
    label: `${department.name}（${departmentTypeLabels[department.type]}）`,
    disabled: department.status !== 'ACTIVE',
  })),
);

const roleOptions = computed(() =>
  roles.value.map((role) => ({
    value: role.id,
    label: role.name,
    disabled: role.status !== 'ACTIVE',
  })),
);

const registrationRoleOptions = computed(() =>
  roleOptions.value.filter((option) => {
    const role = roles.value.find((item) => item.id === option.value);
    return role?.code !== 'SYS_ADMIN';
  }),
);

const userRules: FormRules = {
  username: [
    { required: true, message: '请输入用户名', type: 'error' },
    {
      pattern: /^[a-zA-Z][a-zA-Z0-9._-]*$/,
      message: '用户名必须以字母开头，只能包含字母、数字、点、下划线和短横线',
      type: 'error',
    },
  ],
  displayName: [{ required: true, message: '请输入姓名', type: 'error' }],
  email: [
    { required: true, message: '请输入邮箱', type: 'error' },
    { email: true, message: '请输入有效的邮箱地址', type: 'error' },
  ],
  password: [
    {
      validator: (value: unknown) => {
        if (editingUser.value) {
          return { result: true, message: '' };
        }

        return typeof value === 'string' && value.length >= 12
          ? { result: true, message: '' }
          : { result: false, message: '初始密码至少 12 位', type: 'error' };
      },
      type: 'error',
    },
  ],
};

async function load(): Promise<void> {
  loading.value = true;

  try {
    const result = await adminUsersApi.list({
      page: pagination.page,
      pageSize: pagination.pageSize,
      q: filters.q || undefined,
      status: (filters.status || undefined) as UserSummary['status'] | undefined,
      departmentId: filters.departmentId || undefined,
      includeDescendants: filters.departmentId ? true : undefined,
      roleId: filters.roleId || undefined,
    });
    users.value = result.items;
    pagination.total = result.total;
  } catch {
    MessagePlugin.error('用户列表加载失败，请稍后刷新重试');
  } finally {
    loading.value = false;
  }
}

async function loadOptions(): Promise<void> {
  const departmentList = authStore.hasPermission('system:department:read')
    ? await adminDepartmentsApi.flat()
    : [];
  const roleResult = authStore.hasPermission('system:role:read')
    ? await adminRolesApi.list({ page: 1, pageSize: 100 })
    : { items: [] as RoleListItem[] };
  departments.value = departmentList;
  roles.value = roleResult.items;
}

async function loadPendingRegistrationCount(): Promise<void> {
  if (!canReviewRegistration.value) {
    pendingRegistrationCount.value = 0;
    return;
  }

  const result = await adminUsersApi.list({ page: 1, pageSize: 1, status: 'PENDING' });
  pendingRegistrationCount.value = result.total;
}

async function refreshUsers(): Promise<void> {
  await Promise.all([load(), loadPendingRegistrationCount()]);
}

function showPendingRegistrations(): void {
  filters.q = '';
  filters.departmentId = '';
  filters.roleId = '';
  filters.status = 'PENDING';
  search();
}

function search(): void {
  pagination.page = 1;
  void load();
}

function resetFilters(): void {
  filters.q = '';
  filters.status = '';
  filters.departmentId = '';
  filters.roleId = '';
  search();
}

function handlePageChange(page: number): void {
  pagination.page = page;
  void load();
}

function handlePageSizeChange(pageSize: number): void {
  pagination.pageSize = pageSize;
  pagination.page = 1;
  void load();
}

function resetForm(): void {
  userForm.username = '';
  userForm.displayName = '';
  userForm.email = '';
  userForm.phone = '';
  userForm.password = '';
  userForm.primaryDepartmentId = '';
  userForm.roleIds = [];
  formRef.value?.clearValidate();
}

function openCreate(): void {
  editingUser.value = null;
  resetForm();
  userDialogVisible.value = true;
}

async function openEdit(user: UserSummary): Promise<void> {
  const detail = await adminUsersApi.get(user.id);
  editingUser.value = detail;
  userForm.username = detail.username;
  userForm.displayName = detail.displayName;
  userForm.email = detail.email;
  userForm.phone = detail.phone ?? '';
  userForm.password = '';
  userForm.primaryDepartmentId = detail.primaryDepartmentId ?? '';
  userForm.roleIds = detail.roles.map((role) => role.id);
  formRef.value?.clearValidate();
  userDialogVisible.value = true;
}

async function submitUser(): Promise<void> {
  const result = await formRef.value?.validate();

  if (result !== true) {
    return;
  }

  submitting.value = true;

  try {
    if (editingUser.value) {
      await adminUsersApi.update(editingUser.value.id, {
        username: userForm.username,
        displayName: userForm.displayName,
        email: userForm.email,
        phone: userForm.phone || null,
        primaryDepartmentId: userForm.primaryDepartmentId || null,
      });

      if (canAssignRoles.value) {
        await adminUsersApi.setRoles(editingUser.value.id, { roleIds: userForm.roleIds });
      }

      MessagePlugin.success('用户信息已保存');
    } else {
      const created = await adminUsersApi.create({
        username: userForm.username,
        displayName: userForm.displayName,
        email: userForm.email,
        phone: userForm.phone || null,
        password: userForm.password,
        primaryDepartmentId: userForm.primaryDepartmentId || null,
      });

      if (canAssignRoles.value && userForm.roleIds.length > 0) {
        await adminUsersApi.setRoles(created.id, { roleIds: userForm.roleIds });
      }

      MessagePlugin.success('用户已创建');
    }

    userDialogVisible.value = false;
    await load();
  } finally {
    submitting.value = false;
  }
}

async function openRoleDialog(user: UserSummary): Promise<void> {
  const detail = await adminUsersApi.get(user.id);
  roleTarget.value = user;
  roleSelection.value = detail.roles.map((role) => role.id);
  roleDialogVisible.value = true;
}

async function submitRoles(): Promise<void> {
  if (!roleTarget.value) {
    return;
  }

  roleSubmitting.value = true;

  try {
    await adminUsersApi.setRoles(roleTarget.value.id, { roleIds: roleSelection.value });
    MessagePlugin.success('角色已更新');
    roleDialogVisible.value = false;
    await load();
  } finally {
    roleSubmitting.value = false;
  }
}

async function loadRegistrationHistory(userId: string): Promise<void> {
  historyLoading.value = true;
  try {
    registrationHistory.value = await adminUsersApi.registrationHistory(userId);
  } catch {
    registrationHistory.value = [];
    MessagePlugin.error('审核历史加载失败，请稍后重试');
  } finally {
    historyLoading.value = false;
  }
}

async function openRegistrationReview(user: UserSummary): Promise<void> {
  try {
    const detail = await adminUsersApi.get(user.id);
    if (detail.status !== 'PENDING') {
      MessagePlugin.warning('这条注册申请已发生变化，请刷新列表后重试');
      await refreshUsers();
      return;
    }

    registrationReviewTarget.value = detail;
    registrationReviewForm.primaryDepartmentId = detail.primaryDepartmentId ?? '';
    registrationReviewForm.roleIds = detail.roles
      .filter((role) => role.code !== 'SYS_ADMIN')
      .map((role) => role.id);
    registrationReviewVisible.value = true;
    await loadRegistrationHistory(detail.id);
  } catch (error) {
    MessagePlugin.error(toUserMessage(error, '无法读取注册申请，请刷新后重试'));
  }
}

async function openRegistrationHistory(user: UserSummary): Promise<void> {
  historyTarget.value = user;
  historyVisible.value = true;
  await loadRegistrationHistory(user.id);
}

async function submitRegistrationReview(): Promise<void> {
  const target = registrationReviewTarget.value;
  if (!target || registrationReviewSubmitting.value) return;

  if (!registrationReviewForm.primaryDepartmentId) {
    MessagePlugin.warning('请先为申请人选择主部门');
    return;
  }
  if (registrationReviewForm.roleIds.length === 0) {
    MessagePlugin.warning('请至少为申请人分配一个启用角色');
    return;
  }

  registrationReviewSubmitting.value = true;
  try {
    await adminUsersApi.approveRegistration(target.id, {
      primaryDepartmentId: registrationReviewForm.primaryDepartmentId,
      roleIds: [...registrationReviewForm.roleIds],
    });

    MessagePlugin.success(`已通过 ${target.displayName} 的注册申请，账号现已开通`);
    registrationReviewVisible.value = false;
    registrationReviewTarget.value = null;
    await refreshUsers();
  } catch (error) {
    MessagePlugin.error(toUserMessage(error, '审核未完成，请检查部门和角色配置后重试'));
  } finally {
    registrationReviewSubmitting.value = false;
  }
}

function rejectRegistration(user: UserSummary): void {
  rejectTarget.value = user;
  rejectReason.value = '';
  rejectDialogVisible.value = true;
}

function closeRejectDialog(): void {
  if (rejectSubmitting.value) return;
  rejectDialogVisible.value = false;
  rejectTarget.value = null;
  rejectReason.value = '';
}

async function confirmRejectRegistration(): Promise<void> {
  if (!rejectTarget.value || rejectSubmitting.value) return;

  rejectSubmitting.value = true;
  try {
    await adminUsersApi.rejectRegistration(rejectTarget.value.id, {
      reason: rejectReason.value.trim() || undefined,
    });
    MessagePlugin.success('已拒绝注册申请');
    rejectDialogVisible.value = false;
    rejectTarget.value = null;
    rejectReason.value = '';
    await refreshUsers();
  } catch (error) {
    MessagePlugin.error(toUserMessage(error, '拒绝申请失败，请刷新后重试'));
  } finally {
    rejectSubmitting.value = false;
  }
}

function toggleStatus(user: UserSummary): void {
  const disabling = user.status === 'ACTIVE';
  const dialog = DialogPlugin.confirm({
    header: disabling ? '停用用户' : '启用用户',
    body: disabling
      ? `停用后 ${user.displayName} 的有效会话会立即失效，确认继续？`
      : `确认启用用户 ${user.displayName}？`,
    theme: disabling ? 'warning' : 'info',
    confirmBtn: disabling ? '确认停用' : '确认启用',
    cancelBtn: '取消',
    onConfirm: async () => {
      if (disabling) {
        await adminUsersApi.disable(user.id);
      } else {
        await adminUsersApi.enable(user.id);
      }

      dialog.destroy();
      MessagePlugin.success(disabling ? '用户已停用' : '用户已启用');
      await load();
    },
    onCancel: () => dialog.destroy(),
  });
}

onMounted(async () => {
  await Promise.all([load(), loadOptions(), loadPendingRegistrationCount()]);
});
</script>

<template>
  <div class="doccrm-page admin-page">
    <AppPageHeader
      title="用户管理"
      description="管理企业账号、所属部门与角色；自助注册申请由系统管理员统一审核。"
      :breadcrumbs="[{ label: '系统管理' }, { label: '用户管理' }]"
    >
      <template #actions>
        <t-button variant="outline" @click="refreshUsers">
          <template #icon><RefreshIcon /></template>
          刷新
        </t-button>
        <t-button v-if="canCreate" theme="primary" @click="openCreate">
          <template #icon><AddIcon /></template>
          新建用户
        </t-button>
      </template>
    </AppPageHeader>

    <t-card v-if="canReviewRegistration" class="registration-review-card">
      <div class="registration-review-card__content">
        <div>
          <div class="registration-review-card__title">注册账号审核</div>
          <p class="registration-review-card__description">
            新用户注册后会进入待审核状态，由系统管理员分配主部门和角色并开通账号。
          </p>
        </div>
        <div class="registration-review-card__actions">
          <t-tag :theme="pendingRegistrationCount > 0 ? 'warning' : 'success'" variant="light">
            {{ pendingRegistrationCount }} 条待审核
          </t-tag>
          <t-button
            theme="primary"
            variant="outline"
            :disabled="pendingRegistrationCount === 0"
            @click="showPendingRegistrations"
          >
            查看待审核申请
          </t-button>
        </div>
      </div>
    </t-card>

    <t-card class="admin-filter">
      <t-form :data="filters" layout="inline" label-width="0">
        <t-form-item>
          <t-input
            v-model="filters.q"
            clearable
            placeholder="搜索姓名、用户名、邮箱或手机号"
            class="admin-filter__search"
            @enter="search"
          >
            <template #prefix-icon><SearchIcon /></template>
          </t-input>
        </t-form-item>
        <t-form-item>
          <t-select
            v-model="filters.status"
            clearable
            placeholder="用户状态"
            class="admin-filter__select"
            :options="[
              { label: '待审核', value: 'PENDING' },
              { label: '已拒绝', value: 'REJECTED' },
              { label: '启用', value: 'ACTIVE' },
              { label: '停用', value: 'DISABLED' },
              { label: '锁定', value: 'LOCKED' },
            ]"
          />
        </t-form-item>
        <t-form-item>
          <t-select
            v-model="filters.departmentId"
            clearable
            filterable
            placeholder="所属部门/团队"
            class="admin-filter__select admin-filter__select--wide"
            :options="departmentOptions"
          />
        </t-form-item>
        <t-form-item>
          <t-select
            v-model="filters.roleId"
            clearable
            filterable
            placeholder="角色"
            class="admin-filter__select"
            :options="roleOptions"
          />
        </t-form-item>
        <t-form-item>
          <t-space size="8px">
            <t-button theme="primary" @click="search">查询</t-button>
            <t-button variant="outline" @click="resetFilters">重置</t-button>
          </t-space>
        </t-form-item>
      </t-form>
    </t-card>

    <t-card>
      <t-table
        row-key="id"
        :data="users"
        :loading="loading"
        table-layout="fixed"
        :columns="[
          { colKey: 'displayName', title: '姓名', width: 115 },
          { colKey: 'username', title: '用户名', width: 100 },
          { colKey: 'primaryDepartment', title: '主部门', width: 110 },
          { colKey: 'teams', title: '所属团队', width: 125 },
          { colKey: 'roles', title: '角色', width: 150 },
          { colKey: 'status', title: '状态', width: 85 },
          { colKey: 'createdAt', title: '申请/登录时间', width: 145 },
          {
            colKey: 'operations',
            title: '操作',
            width: canResetPassword ? 300 : 250,
            fixed: 'right',
          },
        ]"
        empty="暂无用户"
      >
        <template #displayName="{ row }">
          <div class="admin-user-cell">
            <span class="admin-user-cell__name">{{ row.displayName }}</span>
            <span class="admin-user-cell__email">{{ row.email }}</span>
            <span v-if="row.registrationAttempt > 1" class="admin-user-cell__attempt">
              第 {{ row.registrationAttempt }} 次申请
            </span>
          </div>
        </template>
        <template #primaryDepartment="{ row }">
          {{ row.primaryDepartment?.name ?? '未分配' }}
        </template>
        <template #teams="{ row }">
          <span v-if="row.teams.length === 0" class="doccrm-text-secondary">—</span>
          <t-space v-else size="4px" break-line>
            <t-tag v-for="team in row.teams" :key="team.id" size="small" variant="light">
              {{ team.name }}
            </t-tag>
          </t-space>
        </template>
        <template #roles="{ row }">
          <span v-if="row.roles.length === 0" class="doccrm-text-secondary">未分配</span>
          <t-space v-else size="4px" break-line>
            <t-tag
              v-for="role in row.roles"
              :key="role.id"
              size="small"
              theme="primary"
              variant="light"
            >
              {{ role.name }}
            </t-tag>
          </t-space>
        </template>
        <template #status="{ row }">
          <t-tag
            :theme="
              row.status === 'ACTIVE'
                ? 'success'
                : row.status === 'PENDING' || row.status === 'LOCKED'
                  ? 'warning'
                  : 'default'
            "
            variant="light"
          >
            {{ userStatusLabels[row.status as keyof typeof userStatusLabels] }}
          </t-tag>
        </template>
        <template #createdAt="{ row }">
          {{
            formatDateTime(
              row.status === 'PENDING' || row.status === 'REJECTED'
                ? (row.registrationSubmittedAt ?? row.createdAt)
                : row.lastLoginAt,
            )
          }}
        </template>
        <template #operations="{ row }">
          <t-space size="4px">
            <template v-if="row.status === 'PENDING'">
              <t-link
                v-if="canReviewRegistration"
                theme="primary"
                hover="color"
                @click="openRegistrationReview(row)"
              >
                审核申请
              </t-link>
              <t-link
                v-if="canReviewRegistration"
                theme="danger"
                hover="color"
                @click="rejectRegistration(row)"
              >
                拒绝
              </t-link>
              <t-link
                v-if="canReviewRegistration"
                theme="primary"
                hover="color"
                @click="openRegistrationHistory(row)"
              >
                审核历史
              </t-link>
              <span v-if="!canReviewRegistration" class="doccrm-text-secondary">
                等待系统管理员审核
              </span>
            </template>
            <template v-else-if="row.status === 'REJECTED'">
              <span class="doccrm-text-secondary">注册申请已拒绝</span>
              <t-link
                v-if="canReviewRegistration"
                theme="primary"
                hover="color"
                @click="openRegistrationHistory(row)"
              >
                查看审核历史
              </t-link>
            </template>
            <template v-else>
              <t-link v-if="canUpdate" theme="primary" hover="color" @click="openEdit(row)">
                编辑
              </t-link>
              <t-link
                v-if="canAssignRoles"
                theme="primary"
                hover="color"
                @click="openRoleDialog(row)"
              >
                角色
              </t-link>
              <t-link
                v-if="canResetPassword"
                theme="primary"
                hover="color"
                @click="openPasswordDialog(row)"
              >
                重置密码
              </t-link>
              <t-link
                v-if="canDisable && row.status !== 'REJECTED'"
                :theme="row.status === 'ACTIVE' ? 'danger' : 'success'"
                hover="color"
                @click="toggleStatus(row)"
              >
                {{ row.status === 'ACTIVE' ? '停用' : '启用' }}
              </t-link>
              <t-link
                v-if="canReviewRegistration"
                theme="primary"
                hover="color"
                @click="openRegistrationHistory(row)"
              >
                审核历史
              </t-link>
              <span
                v-if="!canUpdate && !canAssignRoles && !canDisable && !canResetPassword"
                class="doccrm-text-secondary"
              >
                —
              </span>
            </template>
            <t-link
              v-if="canResetPassword && (row.status === 'PENDING' || row.status === 'REJECTED')"
              theme="primary"
              hover="color"
              @click="openPasswordDialog(row)"
            >
              重置密码
            </t-link>
          </t-space>
        </template>
      </t-table>

      <div class="admin-pagination">
        <t-pagination
          :current="pagination.page"
          :page-size="pagination.pageSize"
          :total="pagination.total"
          :page-size-options="[10, 20, 50]"
          @current-change="handlePageChange"
          @page-size-change="handlePageSizeChange"
        />
      </div>
    </t-card>

    <t-dialog
      v-model:visible="userDialogVisible"
      :header="editingUser ? '编辑用户' : '新建用户'"
      width="640px"
      :confirm-btn="{ content: editingUser ? '保存' : '创建', loading: submitting }"
      cancel-btn="取消"
      @confirm="submitUser"
    >
      <t-form
        ref="formRef"
        :data="userForm"
        :rules="userRules"
        label-width="92px"
        class="admin-form"
      >
        <t-form-item label="用户名" name="username">
          <t-input v-model="userForm.username" placeholder="例如 zhangsan" />
        </t-form-item>
        <t-form-item label="姓名" name="displayName">
          <t-input v-model="userForm.displayName" placeholder="请输入姓名" />
        </t-form-item>
        <t-form-item label="邮箱" name="email">
          <t-input v-model="userForm.email" placeholder="name@company.com" />
        </t-form-item>
        <t-form-item label="手机号" name="phone">
          <t-input v-model="userForm.phone" placeholder="可选" />
        </t-form-item>
        <t-form-item v-if="!editingUser" label="初始密码" name="password">
          <t-input v-model="userForm.password" type="password" placeholder="至少 12 位" />
        </t-form-item>
        <t-form-item label="主部门" name="primaryDepartmentId">
          <t-select
            v-model="userForm.primaryDepartmentId"
            clearable
            filterable
            placeholder="选择主部门"
            :options="departmentOptions"
          />
        </t-form-item>
        <t-form-item v-if="canAssignRoles" label="角色" name="roleIds">
          <t-select
            v-model="userForm.roleIds"
            multiple
            filterable
            clearable
            placeholder="选择角色"
            :options="roleOptions"
          />
        </t-form-item>
      </t-form>
    </t-dialog>

    <t-dialog
      :visible="passwordDialogVisible"
      destroy-on-close
      header="重置用户密码"
      width="min(560px, 94vw)"
      :confirm-btn="{
        content: '重置密码',
        loading: passwordSubmitting,
        disabled: passwordSubmitting || !!passwordError || passwordMismatch,
      }"
      :cancel-btn="{ content: '取消', disabled: passwordSubmitting }"
      :close-btn="!passwordSubmitting"
      :close-on-overlay-click="false"
      :close-on-esc-keydown="!passwordSubmitting"
      @close="closePasswordDialog"
      @confirm="submitPasswordReset"
    >
      <div v-if="passwordTarget" class="registration-review-summary">
        <strong>{{ passwordTarget.displayName }}</strong>
        <span>{{ passwordTarget.email }}</span>
      </div>
      <p class="admin-dialog-tip">
        重置后，该用户的登录状态和文档编辑会话将失效，需使用新密码重新登录。
      </p>
      <t-form :data="passwordForm" label-width="104px" class="admin-form" @submit.prevent>
        <t-form-item label="新密码" name="newPassword">
          <t-input
            v-model="passwordForm.newPassword"
            type="password"
            autocomplete="new-password"
            placeholder="请输入 12 至 128 位新密码"
            :disabled="passwordSubmitting"
            :status="passwordForm.newPassword && passwordError ? 'error' : undefined"
            :tips="passwordForm.newPassword ? passwordError : '新密码长度必须为 12 至 128 位'"
          />
        </t-form-item>
        <t-form-item label="确认新密码" name="confirmPassword">
          <t-input
            v-model="passwordForm.confirmPassword"
            type="password"
            autocomplete="new-password"
            placeholder="请再次输入新密码"
            :disabled="passwordSubmitting"
            :status="passwordForm.confirmPassword && passwordMismatch ? 'error' : undefined"
            :tips="passwordForm.confirmPassword && passwordMismatch ? '两次输入的新密码不一致' : ''"
          />
        </t-form-item>
      </t-form>
    </t-dialog>

    <t-dialog
      v-model:visible="registrationReviewVisible"
      header="审核注册申请"
      width="min(620px, 94vw)"
      :confirm-btn="{ content: '审核通过并开通账号', loading: registrationReviewSubmitting }"
      cancel-btn="取消"
      @confirm="submitRegistrationReview"
    >
      <div v-if="registrationReviewTarget" class="registration-review-summary">
        <strong>{{ registrationReviewTarget.displayName }}</strong>
        <span>{{ registrationReviewTarget.email }}</span>
        <span>账号：{{ registrationReviewTarget.username }}</span>
        <span>
          第 {{ registrationReviewTarget.registrationAttempt }} 次申请，提交时间：{{
            formatDateTime(
              registrationReviewTarget.registrationSubmittedAt ??
                registrationReviewTarget.createdAt,
            )
          }}
        </span>
      </div>
      <p class="admin-dialog-tip">
        请先分配主部门和至少一个启用角色。审核通过后，该用户即可使用注册邮箱和密码登录。
      </p>
      <div v-if="registrationReviewTarget" class="registration-history">
        <div class="registration-history__title">申请与审核记录</div>
        <p v-if="historyLoading" class="registration-history__empty">审核历史加载中…</p>
        <p v-else-if="registrationHistory.length === 0" class="registration-history__empty">
          暂无审核历史
        </p>
        <ol v-else class="registration-history__list">
          <li
            v-for="item in registrationHistory"
            :key="item.id"
            class="registration-history__item"
            :class="`registration-history__item--${item.action.toLowerCase()}`"
          >
            <div class="registration-history__head">
              <strong>{{ registrationHistoryLabels[item.action] }}</strong>
              <span>{{ formatDateTime(item.createdAt) }}</span>
            </div>
            <div class="registration-history__meta">
              <span v-if="item.attempt">第 {{ item.attempt }} 次申请</span>
              <span v-if="item.reviewer">审核人：{{ item.reviewer.displayName }}</span>
            </div>
            <p v-if="item.reason" class="registration-history__reason">
              拒绝原因：{{ item.reason }}
            </p>
          </li>
        </ol>
      </div>
      <t-form :data="registrationReviewForm" label-width="92px" class="admin-form">
        <t-form-item label="主部门" name="primaryDepartmentId">
          <t-select
            v-model="registrationReviewForm.primaryDepartmentId"
            filterable
            placeholder="请选择主部门"
            :options="departmentOptions"
          />
        </t-form-item>
        <t-form-item label="系统角色" name="roleIds">
          <t-select
            v-model="registrationReviewForm.roleIds"
            multiple
            filterable
            clearable
            placeholder="至少选择一个角色"
            :options="registrationRoleOptions"
          />
        </t-form-item>
      </t-form>
    </t-dialog>

    <t-dialog
      :visible="rejectDialogVisible"
      header="拒绝注册申请"
      width="min(560px, 94vw)"
      :confirm-btn="{
        content: '确认拒绝',
        theme: 'danger',
        loading: rejectSubmitting,
        disabled: rejectSubmitting,
      }"
      :cancel-btn="{ content: '再检查一下', disabled: rejectSubmitting }"
      :close-btn="!rejectSubmitting"
      :close-on-overlay-click="false"
      :close-on-esc-keydown="!rejectSubmitting"
      @close="closeRejectDialog"
      @confirm="confirmRejectRegistration"
    >
      <div v-if="rejectTarget" class="registration-review-summary">
        <strong>{{ rejectTarget.displayName }}</strong>
        <span>{{ rejectTarget.email }}</span>
      </div>
      <p class="admin-dialog-tip">
        拒绝后该账号不能登录，但会保留历史审核记录；申请人可使用同一邮箱重新提交注册申请。
      </p>
      <t-form label-width="92px" class="admin-form">
        <t-form-item label="拒绝原因">
          <t-textarea
            v-model="rejectReason"
            placeholder="选填，例如：资料不完整。拒绝原因会保留在审核历史中"
            :maxlength="500"
            :autosize="{ minRows: 3, maxRows: 6 }"
            :disabled="rejectSubmitting"
          />
        </t-form-item>
      </t-form>
    </t-dialog>

    <t-dialog
      :visible="historyVisible"
      header="注册与审核历史"
      width="min(620px, 94vw)"
      :footer="false"
      @close="historyVisible = false"
    >
      <div v-if="historyTarget" class="registration-review-summary">
        <strong>{{ historyTarget.displayName }}</strong>
        <span>{{ historyTarget.email }}</span>
      </div>
      <p v-if="historyLoading" class="registration-history__empty">审核历史加载中…</p>
      <p v-else-if="registrationHistory.length === 0" class="registration-history__empty">
        暂无审核历史
      </p>
      <ol v-else class="registration-history__list">
        <li
          v-for="item in registrationHistory"
          :key="item.id"
          class="registration-history__item"
          :class="`registration-history__item--${item.action.toLowerCase()}`"
        >
          <div class="registration-history__head">
            <strong>{{ registrationHistoryLabels[item.action] }}</strong>
            <span>{{ formatDateTime(item.createdAt) }}</span>
          </div>
          <div class="registration-history__meta">
            <span v-if="item.attempt">第 {{ item.attempt }} 次申请</span>
            <span v-if="item.reviewer">审核人：{{ item.reviewer.displayName }}</span>
          </div>
          <p v-if="item.reason" class="registration-history__reason">拒绝原因：{{ item.reason }}</p>
        </li>
      </ol>
    </t-dialog>

    <t-dialog
      v-model:visible="roleDialogVisible"
      header="分配角色"
      width="560px"
      :confirm-btn="{ content: '保存', loading: roleSubmitting }"
      cancel-btn="取消"
      @confirm="submitRoles"
    >
      <p class="admin-dialog-tip">
        用户的功能权限为所有启用角色的并集；数据范围按同资源同操作进行限制性求交。
      </p>
      <t-select
        v-model="roleSelection"
        multiple
        filterable
        clearable
        placeholder="选择角色"
        :options="roleOptions"
        style="width: 100%"
      />
    </t-dialog>
  </div>
</template>

<style scoped>
.admin-page {
  padding-bottom: 24px;
}

.admin-filter {
  margin-bottom: 16px;
}

.registration-review-card {
  margin-bottom: 16px;
  border-color: var(--td-brand-color-focus);
  background: linear-gradient(120deg, rgba(23, 105, 224, 0.07), rgba(22, 140, 230, 0.025));
}

.registration-review-card__content,
.registration-review-card__actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.registration-review-card__title {
  font-weight: 650;
  color: var(--td-text-color-primary);
}

.registration-review-card__description {
  margin: 5px 0 0;
  color: var(--td-text-color-secondary);
  font-size: 13px;
}

.registration-review-card__actions {
  flex-shrink: 0;
}

.registration-review-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  margin-bottom: 14px;
  padding: 14px 16px;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 8px;
  background: var(--crm-neutral-soft);
}

.registration-review-summary strong {
  color: var(--td-text-color-primary);
}

.registration-review-summary span {
  color: var(--td-text-color-secondary);
  font-size: 13px;
}

.admin-filter__search {
  width: 300px;
}

.admin-filter__select {
  width: 160px;
}

.admin-filter__select--wide {
  width: 200px;
}

.admin-user-cell {
  display: flex;
  flex-direction: column;
  line-height: 1.35;
}

.admin-user-cell__name {
  font-weight: 600;
}

.admin-user-cell__email {
  font-size: var(--crm-font-caption);
  color: var(--td-text-color-placeholder);
}

.admin-user-cell__attempt {
  margin-top: 2px;
  font-size: var(--crm-font-caption);
  color: var(--td-brand-color);
}

.registration-history {
  margin: 0 0 18px;
}

.registration-history__title {
  margin-bottom: 8px;
  font-weight: 600;
  color: var(--td-text-color-primary);
}

.registration-history__empty {
  margin: 0 0 14px;
  color: var(--td-text-color-secondary);
  font-size: 13px;
}

.registration-history__list {
  max-height: 240px;
  padding: 0;
  margin: 0;
  overflow-y: auto;
  list-style: none;
}

.registration-history__item {
  padding: 10px 12px;
  margin-bottom: 8px;
  border-left: 3px solid var(--td-border-level-1-color);
  border-radius: 6px;
  background: var(--crm-neutral-soft);
}

.registration-history__item--approved {
  border-left-color: var(--td-success-color);
}

.registration-history__item--rejected {
  border-left-color: var(--td-error-color);
}

.registration-history__item--resubmitted,
.registration-history__item--submitted {
  border-left-color: var(--td-brand-color);
}

.registration-history__head,
.registration-history__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.registration-history__head span,
.registration-history__meta {
  color: var(--td-text-color-secondary);
  font-size: 12px;
}

.registration-history__reason {
  margin: 6px 0 0;
  color: var(--td-error-color);
  font-size: 13px;
  line-height: 1.6;
}

.admin-pagination {
  display: flex;
  justify-content: flex-end;
  padding-top: 16px;
}

.admin-form {
  padding-top: 8px;
}

.admin-dialog-tip {
  margin: 0 0 16px;
  font-size: 13px;
  color: var(--td-text-color-secondary);
}

@media (max-width: 1366px) {
  .admin-filter__search {
    width: 240px;
  }

  .admin-filter__select {
    width: 140px;
  }

  .admin-filter__select--wide {
    width: 170px;
  }
}

.admin-form :deep(.t-form__label) {
  font-weight: 500;
}
.admin-pagination {
  border-top: 1px solid var(--td-border-level-1-color);
  margin-top: 16px;
}
.admin-filter {
  padding-bottom: 18px;
  border-bottom: 1px solid var(--td-border-level-1-color);
}
.permission-group {
  background: var(--crm-neutral-soft);
}
.permission-group__head {
  flex-wrap: wrap;
  gap: 6px;
}
@media (max-width: 600px) {
  .registration-review-card__content,
  .registration-review-card__actions {
    align-items: flex-start;
    flex-direction: column;
  }
  .registration-review-card__actions {
    width: 100%;
  }
  .registration-review-card__actions :deep(.t-button) {
    width: 100%;
  }
  .role-summary :deep(.t-card__body) {
    grid-template-columns: minmax(0, 1fr);
  }
  .admin-member-toolbar {
    flex-wrap: wrap;
  }
}
</style>
