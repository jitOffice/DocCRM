<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  DialogPlugin,
  MessagePlugin,
  type FormInstanceFunctions,
  type FormRules,
} from 'tdesign-vue-next';
import { AddIcon, RefreshIcon, SearchIcon } from 'tdesign-icons-vue-next';
import type { RoleDetail, RoleListItem } from '@doccrm/shared';
import { adminRolesApi } from '@/services/admin';
import { useAuthStore } from '@/stores/auth';
import { entityStatusLabels, formatDateTime } from '@/utils/format';

const router = useRouter();
const authStore = useAuthStore();
const loading = ref(false);
const canCreate = computed(() => authStore.hasPermission('system:role:create'));
const canUpdate = computed(() => authStore.hasPermission('system:role:update'));
const roles = ref<RoleListItem[]>([]);
const pagination = reactive({ page: 1, pageSize: 20, total: 0 });
const filters = reactive({ q: '', status: '' });

const dialogVisible = ref(false);
const editingRole = ref<RoleDetail | null>(null);
const submitting = ref(false);
const formRef = ref<FormInstanceFunctions>();
const roleForm = reactive({ code: '', name: '', description: '' });

const roleRules: FormRules = {
  name: [{ required: true, message: '请输入角色名称', type: 'error' }],
};

async function load(): Promise<void> {
  loading.value = true;

  try {
    const result = await adminRolesApi.list({
      page: pagination.page,
      pageSize: pagination.pageSize,
      q: filters.q || undefined,
      status: (filters.status || undefined) as RoleListItem['status'] | undefined,
    });
    roles.value = result.items;
    pagination.total = result.total;
  } finally {
    loading.value = false;
  }
}

function search(): void {
  pagination.page = 1;
  void load();
}

function resetFilters(): void {
  filters.q = '';
  filters.status = '';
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

function openCreate(): void {
  editingRole.value = null;
  roleForm.code = '';
  roleForm.name = '';
  roleForm.description = '';
  formRef.value?.clearValidate();
  dialogVisible.value = true;
}

function openEdit(role: RoleListItem): void {
  editingRole.value = role as RoleDetail;
  roleForm.code = role.code;
  roleForm.name = role.name;
  roleForm.description = role.description ?? '';
  formRef.value?.clearValidate();
  dialogVisible.value = true;
}

async function submitRole(): Promise<void> {
  const result = await formRef.value?.validate();

  if (result !== true) {
    return;
  }

  submitting.value = true;

  try {
    if (editingRole.value) {
      await adminRolesApi.update(editingRole.value.id, {
        name: roleForm.name,
        description: roleForm.description || null,
      });
      MessagePlugin.success('角色信息已保存');
    } else {
      const generatedCode =
        'CUSTOM_ROLE_' +
        Date.now().toString(36).toUpperCase() +
        '_' +
        Math.random().toString(36).slice(2, 7).toUpperCase();
      await adminRolesApi.create({
        code: generatedCode,
        name: roleForm.name,
        description: roleForm.description || null,
      });
      MessagePlugin.success('角色已创建');
    }

    dialogVisible.value = false;
    await load();
  } finally {
    submitting.value = false;
  }
}

function toggleStatus(role: RoleListItem): void {
  if (role.isSystem) {
    MessagePlugin.warning('系统内置角色不能停用');
    return;
  }

  const disabling = role.status === 'ACTIVE';
  const dialog = DialogPlugin.confirm({
    header: disabling ? '停用角色' : '启用角色',
    body: disabling
      ? `停用角色 ${role.name} 后，该角色授予的功能权限和数据范围将立即失效。确认继续？`
      : `确认启用角色 ${role.name}？`,
    theme: disabling ? 'warning' : 'info',
    confirmBtn: disabling ? '确认停用' : '确认启用',
    cancelBtn: '取消',
    onConfirm: async () => {
      await adminRolesApi.update(role.id, {
        status: disabling ? 'DISABLED' : 'ACTIVE',
      });
      dialog.destroy();
      MessagePlugin.success(disabling ? '角色已停用' : '角色已启用');
      await load();
    },
    onCancel: () => dialog.destroy(),
  });
}

function openDetail(role: RoleListItem): void {
  void router.push({ name: 'admin-role-detail', params: { id: role.id } });
}

onMounted(load);
</script>

<template>
  <div class="doccrm-page admin-page">
    <AppPageHeader
      title="角色管理"
      description="角色承载功能权限与数据范围。系统内置角色受保护，不可停用或删除。"
      :breadcrumbs="[{ label: '系统管理' }, { label: '角色管理' }]"
    >
      <template #actions>
        <t-button variant="outline" @click="load">
          <template #icon><RefreshIcon /></template>
          刷新
        </t-button>
        <t-button v-if="canCreate" theme="primary" @click="openCreate">
          <template #icon><AddIcon /></template>
          新建角色
        </t-button>
      </template>
    </AppPageHeader>

    <t-card class="admin-filter">
      <t-form :data="filters" layout="inline" label-width="0">
        <t-form-item>
          <t-input
            v-model="filters.q"
            clearable
            placeholder="搜索角色编码或名称"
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
            placeholder="状态"
            class="admin-filter__select"
            :options="[
              { label: '启用', value: 'ACTIVE' },
              { label: '停用', value: 'DISABLED' },
            ]"
          />
        </t-form-item>
        <t-form-item>
          <t-button theme="primary" @click="search">查询</t-button>
          <t-button variant="outline" @click="resetFilters">重置</t-button>
        </t-form-item>
      </t-form>
    </t-card>

    <t-card>
      <t-table
        row-key="id"
        :data="roles"
        :loading="loading"
        table-layout="fixed"
        :columns="[
          { colKey: 'name', title: '角色名称', width: 150 },
          { colKey: 'description', title: '职责说明', minWidth: 200 },
          { colKey: 'memberCount', title: '成员', width: 60 },
          { colKey: 'permissionCount', title: '功能权限', width: 80 },
          { colKey: 'dataScopeCount', title: '数据范围', width: 80 },
          { colKey: 'status', title: '状态', width: 65 },
          { colKey: 'operations', title: '操作', width: 180, fixed: 'right' },
        ]"
        empty="暂无角色"
      >
        <template #description="{ row }">
          <span class="admin-description">{{ row.description || '—' }}</span>
        </template>
        <template #status="{ row }">
          <t-tag :theme="row.status === 'ACTIVE' ? 'success' : 'default'" variant="light">
            {{ entityStatusLabels[row.status as keyof typeof entityStatusLabels] }}
          </t-tag>
        </template>
        <template #createdAt="{ row }">
          {{ formatDateTime(row.createdAt) }}
        </template>
        <template #operations="{ row }">
          <t-space size="4px">
            <t-link theme="primary" hover="color" @click="openDetail(row)">详情</t-link>
            <t-link v-if="canUpdate" theme="primary" hover="color" @click="openEdit(row)">
              编辑
            </t-link>
            <t-link
              v-if="canUpdate && !row.isSystem"
              :theme="row.status === 'ACTIVE' ? 'warning' : 'success'"
              hover="color"
              @click="toggleStatus(row)"
            >
              {{ row.status === 'ACTIVE' ? '停用' : '启用' }}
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
      v-model:visible="dialogVisible"
      :header="editingRole ? '编辑角色' : '新建角色'"
      width="560px"
      :confirm-btn="{ content: editingRole ? '保存' : '创建', loading: submitting }"
      cancel-btn="取消"
      @confirm="submitRole"
    >
      <t-form
        ref="formRef"
        :data="roleForm"
        :rules="roleRules"
        label-width="88px"
        class="admin-form"
      >
        <p class="role-code-hint">角色标识由系统自动生成，无需填写。</p>
        <t-form-item label="角色名称" name="name">
          <t-input v-model="roleForm.name" placeholder="请输入角色名称" />
        </t-form-item>
        <t-form-item label="职责说明" name="description">
          <t-textarea
            v-model="roleForm.description"
            :maxlength="500"
            placeholder="说明该角色的职责与授权边界"
          />
        </t-form-item>
      </t-form>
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
.role-code-hint {
  margin: 0 0 12px;
  color: var(--td-text-color-secondary);
  font-size: var(--crm-font-caption);
}

.admin-filter__search {
  width: 280px;
}

.admin-filter__select {
  width: 140px;
}

.admin-code {
  font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  font-size: 13px;
}

.admin-description {
  color: var(--td-text-color-secondary);
}

.admin-pagination {
  display: flex;
  justify-content: flex-end;
  padding-top: 16px;
}

.admin-form {
  padding-top: 8px;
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
  .role-summary :deep(.t-card__body) {
    grid-template-columns: minmax(0, 1fr);
  }
  .admin-member-toolbar {
    flex-wrap: wrap;
  }
}
</style>
