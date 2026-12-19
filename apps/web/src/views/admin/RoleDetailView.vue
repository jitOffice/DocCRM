<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { MessagePlugin } from 'tdesign-vue-next';
import { ArrowLeftIcon, AddIcon, RefreshIcon } from 'tdesign-icons-vue-next';
import type {
  AuditLogItem,
  DataScopeRuleInput,
  DataScopeType,
  PermissionItem,
  RoleDetail,
  UserSummary,
} from '@doccrm/shared';
import { adminAuditApi, adminPermissionsApi, adminRolesApi } from '@/services/admin';
import { useAuthStore } from '@/stores/auth';
import {
  auditResultLabels,
  dataScopeLabels,
  entityStatusLabels,
  formatAction,
  formatDateTime,
} from '@/utils/format';

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();

const roleId = computed(() => String(route.params.id ?? ''));
const loading = ref(false);
const saving = ref(false);
const role = ref<RoleDetail | null>(null);
const permissions = ref<PermissionItem[]>([]);
const selectedPermissions = ref<string[]>([]);
const scopeRows = reactive<Array<DataScopeRuleInput & { key: number }>>([]);
const members = ref<UserSummary[]>([]);
const auditLogs = ref<AuditLogItem[]>([]);
const activeTab = ref('permissions');
let scopeKey = 0;

const canUpdate = computed(() => authStore.hasPermission('system:role:update'));
const canReadCatalog = computed(() => authStore.hasPermission('system:permission:read'));
const isSystemAdminRole = computed(() => role.value?.code === 'SYS_ADMIN');
const canEditPermissions = computed(() => canUpdate.value && !isSystemAdminRole.value);
const canEditScopes = computed(() => canUpdate.value && !isSystemAdminRole.value);

const permissionGroups = computed(() => {
  const groups = new Map<string, PermissionItem[]>();

  for (const permission of permissions.value) {
    const list = groups.get(permission.module) ?? [];
    list.push(permission);
    groups.set(permission.module, list);
  }

  return [...groups.entries()].map(([module, items]) => ({
    module,
    label: module === 'system' ? '系统管理' : module,
    items,
  }));
});

const scopeTypeOptions = (Object.keys(dataScopeLabels) as DataScopeType[]).map((value) => ({
  value,
  label: dataScopeLabels[value],
}));

async function load(): Promise<void> {
  if (!roleId.value) {
    return;
  }

  loading.value = true;

  try {
    const [detail, roleMembers, logs] = await Promise.all([
      adminRolesApi.get(roleId.value),
      adminRolesApi.members(roleId.value),
      adminAuditApi.list({
        page: 1,
        pageSize: 50,
        resourceType: 'role',
        resourceId: roleId.value,
      }),
    ]);
    role.value = detail;
    selectedPermissions.value = detail.permissions.map((permission) => permission.code);
    permissions.value = canReadCatalog.value
      ? await adminPermissionsApi.list()
      : detail.permissions;
    scopeRows.splice(
      0,
      scopeRows.length,
      ...detail.dataScopes.map((scope) => ({
        key: ++scopeKey,
        resourceCode: scope.resourceCode,
        action: scope.action,
        scopeType: scope.scopeType,
        includeDescendants: scope.includeDescendants,
      })),
    );
    members.value = roleMembers;
    auditLogs.value = logs.items;
  } finally {
    loading.value = false;
  }
}

async function savePermissions(): Promise<void> {
  if (!role.value || isSystemAdminRole.value) {
    return;
  }

  saving.value = true;

  try {
    await adminRolesApi.setPermissions(role.value.id, {
      permissionCodes: selectedPermissions.value,
    });
    MessagePlugin.success('功能权限已保存');
    await load();
  } finally {
    saving.value = false;
  }
}

function addScope(): void {
  scopeRows.push({
    key: ++scopeKey,
    resourceCode: '',
    action: 'read',
    scopeType: 'SELF',
    includeDescendants: false,
  });
}

function removeScope(index: number): void {
  scopeRows.splice(index, 1);
}

async function saveScopes(): Promise<void> {
  if (!role.value || isSystemAdminRole.value) {
    return;
  }

  const invalid = scopeRows.some(
    (scope) => !scope.resourceCode.trim() || !scope.action.trim() || !scope.scopeType,
  );

  if (invalid) {
    MessagePlugin.warning('请完整填写资源编码、操作和数据范围');
    return;
  }

  saving.value = true;

  try {
    await adminRolesApi.setDataScopes(role.value.id, {
      scopes: scopeRows.map((scope) => ({
        resourceCode: scope.resourceCode.trim().toLowerCase(),
        action: scope.action.trim().toLowerCase(),
        scopeType: scope.scopeType,
        includeDescendants:
          scope.scopeType === 'DEPARTMENT' ? Boolean(scope.includeDescendants) : false,
      })),
    });
    MessagePlugin.success('数据范围已保存');
    await load();
  } finally {
    saving.value = false;
  }
}

function back(): void {
  void router.push({ name: 'admin-roles' });
}

onMounted(load);
</script>

<template>
  <div class="doccrm-page admin-page">
    <AppPageHeader
      :title="role ? `${role.name} · 角色详情` : '角色详情'"
      :description="role?.description || '配置角色的功能权限、数据范围与成员。'"
      :breadcrumbs="[
        { label: '系统管理' },
        { label: '角色管理', to: '/admin/roles' },
        { label: role?.name || '角色详情' },
      ]"
    >
      <template #actions>
        <t-button variant="outline" @click="back">
          <template #icon><ArrowLeftIcon /></template>
          返回列表
        </t-button>
        <t-button variant="outline" :loading="loading" @click="load">
          <template #icon><RefreshIcon /></template>
          刷新
        </t-button>
      </template>
    </AppPageHeader>

    <t-card v-if="role" class="role-summary">
      <div class="role-summary__item">
        <span>状态</span>
        <t-tag :theme="role.status === 'ACTIVE' ? 'success' : 'default'" variant="light">
          {{ entityStatusLabels[role.status] }}
        </t-tag>
      </div>
      <div class="role-summary__item">
        <span>角色类型</span>
        <t-tag :theme="role.isSystem ? 'warning' : 'primary'" variant="light">
          {{ role.isSystem ? '系统内置' : '业务角色' }}
        </t-tag>
      </div>
      <div class="role-summary__item">
        <span>授权方式</span>
        <t-tag :theme="isSystemAdminRole ? 'warning' : 'default'" variant="light">
          {{ isSystemAdminRole ? '系统维护' : '手工配置' }}
        </t-tag>
      </div>
      <div class="role-summary__item">
        <span>成员</span>
        <strong>{{ role.memberCount }}</strong>
      </div>
      <div class="role-summary__item">
        <span>功能权限</span>
        <strong>{{ role.permissionCount }}</strong>
      </div>
      <div class="role-summary__item">
        <span>数据范围</span>
        <strong>{{ role.dataScopeCount }}</strong>
      </div>
    </t-card>

    <t-card :loading="loading">
      <t-tabs v-model="activeTab">
        <t-tab-panel value="permissions" label="功能权限">
          <div class="role-tab-head">
            <div>
              <h3>功能权限</h3>
              <p>功能权限按模块分组。多个角色的功能权限取并集。</p>
            </div>
            <t-button
              v-if="canEditPermissions"
              theme="primary"
              :loading="saving"
              @click="savePermissions"
            >
              保存权限
            </t-button>
          </div>

          <t-alert
            v-if="isSystemAdminRole"
            theme="warning"
            message="超级管理员功能权限由系统维护，自动包含数据库全部启用权限；不能在此缩减或修改。"
            class="role-tab-alert"
          />
          <t-alert
            v-else-if="!canUpdate"
            theme="info"
            message="当前账号只有查看权限，不能修改角色授权。"
            class="role-tab-alert"
          />
          <t-alert
            v-else-if="!canReadCatalog"
            theme="warning"
            message="当前账号只能查看已授予的功能权限，不能从完整权限目录中新增授权。"
            class="role-tab-alert"
          />

          <div class="permission-groups">
            <section v-for="group in permissionGroups" :key="group.module" class="permission-group">
              <header class="permission-group__head">
                <h4>{{ group.label }}</h4>
                <span>{{ group.items.length }} 项</span>
              </header>
              <t-checkbox-group v-model="selectedPermissions" :disabled="!canEditPermissions">
                <t-checkbox
                  v-for="permission in group.items"
                  :key="permission.code"
                  :value="permission.code"
                  class="permission-item"
                >
                  <span class="permission-item__name">{{ permission.name }}</span>
                  <span v-if="permission.description" class="permission-item__desc">
                    {{ permission.description }}
                  </span>
                </t-checkbox>
              </t-checkbox-group>
            </section>
          </div>
        </t-tab-panel>

        <t-tab-panel value="data-scopes" label="数据范围">
          <div class="role-tab-head">
            <div>
              <h3>数据范围</h3>
              <p>
                同一资源与操作在多个角色之间执行限制性求交；未配置数据范围时默认拒绝，不自动授予
                ALL。
              </p>
            </div>
            <t-space>
              <t-button v-if="canEditScopes" variant="outline" @click="addScope">
                <template #icon><AddIcon /></template>
                添加规则
              </t-button>
              <t-button v-if="canEditScopes" theme="primary" :loading="saving" @click="saveScopes">
                保存范围
              </t-button>
            </t-space>
          </div>

          <t-alert
            v-if="isSystemAdminRole"
            theme="warning"
            message="超级管理员的数据范围为全公司 ALL，由系统维护，不能改为 SELF、TEAM 或 DEPARTMENT。"
            class="role-tab-alert"
          />
          <t-alert
            v-else
            theme="warning"
            message="SELF（本人）、TEAM（所属团队）、DEPARTMENT（所属部门）、SHARED（显式共享）、ALL（部署范围）均为显式配置项；未配置时默认拒绝。"
            class="role-tab-alert"
          />

          <t-table
            row-key="key"
            :data="scopeRows"
            :columns="[
              { colKey: 'resourceCode', title: '资源编码', width: 180 },
              { colKey: 'action', title: '操作', width: 130 },
              { colKey: 'scopeType', title: '范围类型', width: 160 },
              { colKey: 'includeDescendants', title: '包含下级', width: 120 },
              { colKey: 'operations', title: '操作', width: 90 },
            ]"
            empty="尚未配置数据范围，默认拒绝访问业务数据"
          >
            <template #resourceCode="{ row }">
              <t-input
                v-model="row.resourceCode"
                size="small"
                :disabled="!canEditScopes"
                placeholder="例如 customer"
              />
            </template>
            <template #action="{ row }">
              <t-input
                v-model="row.action"
                size="small"
                :disabled="!canEditScopes"
                placeholder="read"
              />
            </template>
            <template #scopeType="{ row }">
              <t-select
                v-model="row.scopeType"
                size="small"
                :disabled="!canEditScopes"
                :options="scopeTypeOptions"
              />
            </template>
            <template #includeDescendants="{ row }">
              <t-checkbox
                v-if="row.scopeType === 'DEPARTMENT'"
                v-model="row.includeDescendants"
                :disabled="!canEditScopes"
              >
                含下级
              </t-checkbox>
              <span v-else class="doccrm-text-secondary">—</span>
            </template>
            <template #operations="{ rowIndex }">
              <t-link v-if="canEditScopes" theme="danger" hover="color" @click="removeScope(rowIndex)">
                删除
              </t-link>
              <span v-else class="doccrm-text-secondary">—</span>
            </template>
          </t-table>
        </t-tab-panel>

        <t-tab-panel value="members" label="角色成员">
          <div class="role-tab-head">
            <div>
              <h3>角色成员</h3>
              <p>成员的角色调整在用户管理中完成，角色变更后旧权限立即失效。</p>
            </div>
          </div>
          <t-table
            row-key="id"
            :data="members"
            :columns="[
              { colKey: 'displayName', title: '姓名', width: 130 },
              { colKey: 'username', title: '用户名', width: 140 },
              { colKey: 'primaryDepartment', title: '主部门', width: 160 },
              { colKey: 'status', title: '状态', width: 90 },
            ]"
            empty="暂无成员"
          >
            <template #primaryDepartment="{ row }">
              {{ row.primaryDepartment?.name ?? '未分配' }}
            </template>
            <template #status="{ row }">
              <t-tag :theme="row.status === 'ACTIVE' ? 'success' : 'default'" variant="light">
                {{ row.status === 'ACTIVE' ? '启用' : '停用' }}
              </t-tag>
            </template>
          </t-table>
        </t-tab-panel>

        <t-tab-panel value="audit" label="授权变更记录">
          <div class="role-tab-head">
            <div>
              <h3>授权变更记录</h3>
              <p>记录该角色的权限与数据范围变更，包含操作者、结果和 traceId。</p>
            </div>
          </div>
          <t-table
            row-key="id"
            :data="auditLogs"
            :columns="[
              { colKey: 'createdAt', title: '时间', width: 160 },
              { colKey: 'action', title: '操作', width: 150 },
              { colKey: 'actor', title: '操作者', width: 150 },
              { colKey: 'summary', title: '摘要', minWidth: 260 },
              { colKey: 'result', title: '结果', width: 90 },
            ]"
            empty="暂无授权变更记录"
          >
            <template #createdAt="{ row }">
              {{ formatDateTime(row.createdAt) }}
            </template>
            <template #action="{ row }">
              {{ formatAction(row.action) }}
            </template>
            <template #actor="{ row }">
              {{ row.actor?.displayName ?? row.actor?.email ?? '—' }}
            </template>
            <template #summary="{ row }">
              {{ row.summary || '—' }}
            </template>
            <template #result="{ row }">
              <t-tag
                :theme="row.result === 'SUCCESS' ? 'success' : 'danger'"
                variant="light"
                size="small"
              >
                {{ auditResultLabels[row.result as keyof typeof auditResultLabels] }}
              </t-tag>
            </template>
          </t-table>
        </t-tab-panel>
      </t-tabs>
    </t-card>
  </div>
</template>

<style scoped>
.admin-page {
  padding-bottom: 24px;
}

.role-summary {
  margin-bottom: 16px;
}

.role-summary :deep(.t-card__body) {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 20px;
}

.role-summary__item {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  color: var(--td-text-color-secondary);
}

.role-summary__item strong {
  font-size: 18px;
  color: var(--td-text-color-primary);
}

.role-summary__code {
  font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  font-size: 15px !important;
}

.role-tab-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 24px;
  margin: 12px 0 16px;
}

.role-tab-head h3 {
  margin: 0 0 4px;
  font-size: var(--crm-font-section);
}

.role-tab-head p {
  max-width: 760px;
  margin: 0;
  font-size: 13px;
  color: var(--td-text-color-secondary);
}

.role-tab-alert {
  margin-bottom: 16px;
}

.permission-groups {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.permission-group {
  padding: 16px;
  border: 1px solid var(--td-border-level-2-color);
  border-radius: var(--crm-radius-control);
}

.permission-group__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding-bottom: 10px;
  margin-bottom: 10px;
  border-bottom: 1px solid var(--td-border-level-2-color);
}

.permission-group__head h4 {
  margin: 0;
  font-size: 15px;
}

.permission-group__head span {
  font-size: var(--crm-font-caption);
  color: var(--td-text-color-placeholder);
}

.permission-item {
  display: flex;
  align-items: flex-start;
  margin-bottom: 12px;
}

.permission-item__name {
  font-weight: 500;
}

.permission-item__code {
  margin-left: 8px;
  font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  font-size: var(--crm-font-caption);
  color: var(--td-text-color-placeholder);
}

.permission-item__desc {
  display: block;
  margin-top: 2px;
  font-size: var(--crm-font-caption);
  color: var(--td-text-color-secondary);
}

@media (max-width: 1366px) {
  .role-summary :deep(.t-card__body) {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .permission-groups {
    grid-template-columns: 1fr;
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
  .role-summary :deep(.t-card__body) {
    grid-template-columns: minmax(0, 1fr);
  }
  .admin-member-toolbar {
    flex-wrap: wrap;
  }
}
</style>
