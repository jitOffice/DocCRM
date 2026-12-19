<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import {
  DialogPlugin,
  MessagePlugin,
  type FormInstanceFunctions,
  type FormRules,
} from 'tdesign-vue-next';
import {
  AddIcon,
  RefreshIcon,
  SearchIcon,
  EditIcon,
  DeleteIcon,
  ChevronRightIcon,
  ChevronDownIcon,
  FolderIcon,
  UsergroupIcon,
  MoreIcon,
} from 'tdesign-icons-vue-next';
import type {
  DepartmentDetail,
  DepartmentNode,
  DepartmentType,
  UserSummary,
  RoleListItem,
} from '@doccrm/shared';
import TeamMemberDialog from '@/components/admin/TeamMemberDialog.vue';
import {
  adminDepartmentsApi,
  adminUsersApi,
  adminRolesApi,
  adminInvitationsApi,
} from '@/services/admin';
import { useAuthStore } from '@/stores/auth';
import {
  departmentTypeLabels,
  entityStatusLabels,
  formatDateTime,
  userStatusLabels,
} from '@/utils/format';

interface FlatNode extends DepartmentNode {
  depth: number;
}

const authStore = useAuthStore();
const loading = ref(false);
const canCreate = computed(() => authStore.hasPermission('system:department:create'));
const canUpdate = computed(() => authStore.hasPermission('system:department:update'));
const canDisable = computed(() => authStore.hasPermission('system:department:disable'));
const departments = ref<DepartmentNode[]>([]);
const users = ref<UserSummary[]>([]);

const departmentDialogVisible = ref(false);
const editingDepartment = ref<DepartmentDetail | null>(null);
const submitting = ref(false);
const formRef = ref<FormInstanceFunctions>();
const departmentForm = reactive({
  parentId: '',
  name: '',
  code: '',
  type: 'COMPANY' as DepartmentType,
  description: '',
  sortOrder: 0,
  leaderId: '',
});

const memberDialogVisible = ref(false);
const memberTarget = ref<DepartmentNode | null>(null);
const members = ref<UserSummary[]>([]);
const memberLoading = ref(false);
const memberSelection = ref<string[]>([]);

const rows = computed<FlatNode[]>(() => flatten(departments.value));

const userOptions = computed(() =>
  users.value.map((user) => ({
    value: user.id,
    label: `${user.displayName}（${user.username}）`,
    disabled: user.status !== 'ACTIVE',
  })),
);

const memberUserOptions = computed(() => {
  const existing = new Set(members.value.map((member) => member.id));

  return userOptions.value.filter((option) => !existing.has(option.value));
});

const parentOptions = computed(() => {
  const result: Array<{ value: string; label: string; disabled?: boolean }> = [];
  const flattened = flatten(departments.value);

  for (const node of flattened) {
    if (editingDepartment.value && descendantIds(editingDepartment.value).has(node.id)) {
      continue;
    }

    if (departmentForm.type === 'COMPANY') {
      continue;
    }

    if (departmentForm.type === 'DEPARTMENT' && !['COMPANY', 'DEPARTMENT'].includes(node.type)) {
      continue;
    }

    if (departmentForm.type === 'TEAM' && node.type !== 'DEPARTMENT') {
      continue;
    }

    result.push({
      value: node.id,
      label: `${'　'.repeat(node.depth)}${node.name}（${departmentTypeLabels[node.type]}）`,
      disabled: node.status !== 'ACTIVE',
    });
  }

  return result;
});

const typeOptions = computed(() => {
  if (!departmentForm.parentId) {
    return [{ value: 'COMPANY', label: '公司' }];
  }

  const parent = rows.value.find((row) => row.id === departmentForm.parentId);

  if (!parent) {
    return [
      { value: 'COMPANY', label: '公司' },
      { value: 'DEPARTMENT', label: '部门' },
      { value: 'TEAM', label: '团队' },
    ];
  }

  if (parent.type === 'COMPANY') {
    return [{ value: 'DEPARTMENT', label: '部门' }];
  }

  if (parent.type === 'DEPARTMENT') {
    return [
      { value: 'DEPARTMENT', label: '部门' },
      { value: 'TEAM', label: '团队' },
    ];
  }

  return [{ value: 'DEPARTMENT', label: '部门' }];
});

const departmentRules: FormRules = {
  name: [{ required: true, message: '请输入组织名称', type: 'error' }],
  code: [
    { required: true, message: '请输入组织编码', type: 'error' },
    {
      pattern: /^[A-Z][A-Z0-9_]*$/,
      message: '编码需以字母开头，仅支持大写字母、数字和下划线',
      type: 'error',
    },
  ],
};

function flatten(nodes: DepartmentNode[], depth = 0): FlatNode[] {
  const result: FlatNode[] = [];

  for (const node of nodes) {
    result.push({ ...node, depth });
    result.push(...flatten(node.children, depth + 1));
  }

  return result;
}

async function load(): Promise<void> {
  loading.value = true;

  try {
    departments.value = await adminDepartmentsApi.tree();
    if (!rows.value.some((row) => row.id === selectedId.value))
      selectedId.value = departments.value[0]?.id ?? '';
    await loadMemberList();
  } finally {
    loading.value = false;
  }
}

async function loadUsers(): Promise<void> {
  if (!authStore.hasPermission('system:user:read')) {
    users.value = [];
    return;
  }

  const all: UserSummary[] = [];
  let page = 1,
    totalPages = 1;
  do {
    const result = await adminUsersApi.list({ page, pageSize: 100, status: 'ACTIVE' });
    all.push(...result.items);
    totalPages = result.totalPages;
    page++;
  } while (page <= totalPages);
  users.value = all;
}

function resetForm(): void {
  departmentForm.parentId = '';
  departmentForm.name = '';
  departmentForm.code = '';
  departmentForm.type = 'COMPANY';
  departmentForm.description = '';
  departmentForm.sortOrder = 0;
  departmentForm.leaderId = '';
  formRef.value?.clearValidate();
}

function openCreate(parent?: DepartmentNode): void {
  editingDepartment.value = null;
  resetForm();

  if (parent) {
    departmentForm.parentId = parent.id;
    departmentForm.type = parent.type === 'DEPARTMENT' ? 'TEAM' : 'DEPARTMENT';
  }

  departmentDialogVisible.value = true;
}

async function openEdit(department: DepartmentNode): Promise<void> {
  const detail = await adminDepartmentsApi.get(department.id);
  editingDepartment.value = detail;
  departmentForm.parentId = detail.parentId ?? '';
  departmentForm.name = detail.name;
  departmentForm.code = detail.code;
  departmentForm.type = detail.type;
  departmentForm.description = detail.description ?? '';
  departmentForm.sortOrder = detail.sortOrder;
  departmentForm.leaderId = detail.leaderId ?? '';
  formRef.value?.clearValidate();
  departmentDialogVisible.value = true;
}

function handleTypeChange(): void {
  if (departmentForm.type === 'COMPANY') {
    departmentForm.parentId = '';
  }
}

async function submitDepartment(): Promise<void> {
  const result = await formRef.value?.validate();

  if (result !== true) {
    return;
  }

  submitting.value = true;

  try {
    if (editingDepartment.value) {
      await adminDepartmentsApi.update(editingDepartment.value.id, {
        parentId: departmentForm.type === 'COMPANY' ? null : departmentForm.parentId || null,
        name: departmentForm.name,
        code: departmentForm.code,
        description: departmentForm.description || null,
        sortOrder: Number(departmentForm.sortOrder) || 0,
        leaderId: departmentForm.leaderId || null,
      });
      MessagePlugin.success('组织信息已保存');
    } else {
      await adminDepartmentsApi.create({
        parentId: departmentForm.type === 'COMPANY' ? null : departmentForm.parentId || null,
        name: departmentForm.name,
        code: departmentForm.code,
        type: departmentForm.type,
        description: departmentForm.description || null,
        sortOrder: Number(departmentForm.sortOrder) || 0,
        leaderId: departmentForm.leaderId || null,
      });
      MessagePlugin.success('组织已创建');
    }

    departmentDialogVisible.value = false;
    await load();
  } finally {
    submitting.value = false;
  }
}

function toggleStatus(department: DepartmentNode): void {
  const disabling = department.status === 'ACTIVE';
  const dialog = DialogPlugin.confirm({
    header: disabling ? '停用组织' : '启用组织',
    body: disabling
      ? `停用 ${department.name} 后，该组织将不再参与数据范围计算，确认继续？`
      : `确认启用 ${department.name}？`,
    theme: disabling ? 'warning' : 'info',
    confirmBtn: disabling ? '确认停用' : '确认启用',
    cancelBtn: '取消',
    onConfirm: async () => {
      if (disabling) {
        await adminDepartmentsApi.disable(department.id);
      } else {
        await adminDepartmentsApi.enable(department.id);
      }

      dialog.destroy();
      MessagePlugin.success(disabling ? '组织已停用' : '组织已启用');
      await load();
    },
    onCancel: () => dialog.destroy(),
  });
}

function removeDepartment(department: DepartmentNode): void {
  const dialog = DialogPlugin.confirm({
    header: '删除组织',
    body: `确认删除 ${department.name}？存在下级组织或成员时服务端会拒绝删除。`,
    theme: 'danger',
    confirmBtn: '确认删除',
    cancelBtn: '取消',
    onConfirm: async () => {
      await adminDepartmentsApi.remove(department.id);
      dialog.destroy();
      MessagePlugin.success('组织已删除');
      await load();
    },
    onCancel: () => dialog.destroy(),
  });
}

async function openMembers(department: DepartmentNode): Promise<void> {
  memberTarget.value = department;
  memberSelection.value = [];
  memberDialogVisible.value = true;
  await loadMembers(department.id);
}

async function loadMembers(departmentId: string): Promise<void> {
  memberLoading.value = true;

  try {
    members.value = await adminDepartmentsApi.members(departmentId);
  } finally {
    memberLoading.value = false;
  }
}

async function addMembers(): Promise<void> {
  if (!memberTarget.value || memberSelection.value.length === 0) {
    return;
  }

  memberLoading.value = true;

  try {
    members.value = await adminDepartmentsApi.addMembers(memberTarget.value.id, {
      userIds: memberSelection.value,
    });
    memberSelection.value = [];
    MessagePlugin.success('团队成员已添加');
    await load();
  } finally {
    memberLoading.value = false;
  }
}

async function removeMember(member: UserSummary): Promise<void> {
  if (!memberTarget.value) {
    return;
  }

  memberLoading.value = true;

  try {
    members.value = await adminDepartmentsApi.removeMember(memberTarget.value.id, member.id);
    MessagePlugin.success('团队成员已移除');
    await load();
  } finally {
    memberLoading.value = false;
  }
}

const selectedId = ref('');
const selectedDepartment = computed(() => rows.value.find((row) => row.id === selectedId.value));
const collapsed = ref(new Set<string>());
const mobileTreeOpen = ref(false);
const memberRows = ref<UserSummary[]>([]),
  memberListLoading = ref(false),
  memberError = ref(false);
const roles = ref<RoleListItem[]>([]),
  selection = ref<string[]>([]);
const filter = reactive({ q: '', roleId: '' });
const page = reactive({ current: 1, size: 15, total: 0 });
const canReadMembers = computed(() => authStore.hasPermission('system:user:read'));
const canEditMember = computed(() => authStore.hasPermission('system:user:update'));
const canDeleteMember = computed(() => authStore.hasPermission('system:user:disable'));
const memberEditorVisible = ref(false),
  editingMember = ref<UserSummary | null>(null);
const allSelected = computed(
  () =>
    memberRows.value.length > 0 &&
    memberRows.value.every((member) => selection.value.includes(member.id)),
);
const visibleRows = computed(() =>
  rows.value.filter(
    (row) =>
      !rows.value.some(
        (parent) =>
          collapsed.value.has(parent.id) &&
          parent.id !== row.id &&
          descendantIds(parent).has(row.id),
      ),
  ),
);
const roleOptions = computed(() =>
  roles.value.map((role) => ({ value: role.id, label: role.name })),
);
const inviteVisible = ref(false),
  inviteSaving = ref(false),
  inviteResult = ref<{ id: string; token: string; expiresAt: string } | null>(null);
const inviteForm = reactive({ departmentId: '', roleIds: [] as string[], expiresInHours: 72 });
const invitationHistory = ref<
  Array<{ id: string; departmentId: string; expiresAt: string; status: string }>
>([]);
const inviteLink = computed(() =>
  inviteResult.value
    ? window.location.origin + '/register#invite=' + encodeURIComponent(inviteResult.value.token)
    : '',
);
const inviteRoleOptions = computed(() =>
  roles.value
    .filter(
      (role) =>
        role.code !== 'SYS_ADMIN' &&
        role.status === 'ACTIVE' &&
        (authStore.roles.some((r) => r.code === 'SYS_ADMIN') ||
          authStore.roles.some((r) => r.id === role.id)),
    )
    .map((role) => ({ value: role.id, label: role.name })),
);
function descendantIds(node: DepartmentNode): Set<string> {
  return new Set([node.id, ...node.children.flatMap((child) => [...descendantIds(child)])]);
}
function toggleNode(id: string) {
  const next = new Set(collapsed.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  collapsed.value = next;
}
function chooseDepartment(id: string) {
  selectedId.value = id;
  mobileTreeOpen.value = false;
  page.current = 1;
  selection.value = [];
  void loadMemberList();
}
let requestSequence = 0;
async function loadMemberList() {
  const current = ++requestSequence;
  selection.value = [];
  if (!canReadMembers.value) {
    memberRows.value = [];
    page.total = 0;
    return;
  }
  memberListLoading.value = true;
  memberError.value = false;
  try {
    const result = await adminUsersApi.list({
      page: page.current,
      pageSize: page.size,
      departmentId: selectedId.value || undefined,
      includeDescendants: true,
      q: filter.q.trim() || undefined,
      roleId: filter.roleId || undefined,
    });
    if (current !== requestSequence) return;
    memberRows.value = result.items;
    page.total = result.total;
    if (!result.items.length && page.current > 1) {
      page.current = 1;
      void loadMemberList();
    }
  } catch {
    if (current === requestSequence) {
      memberRows.value = [];
      page.total = 0;
      memberError.value = true;
    }
  } finally {
    if (current === requestSequence) memberListLoading.value = false;
  }
}
let searchTimer: ReturnType<typeof setTimeout> | undefined;
watch(
  () => filter.q,
  () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      page.current = 1;
      void loadMemberList();
    }, 300);
  },
);
watch(
  () => filter.roleId,
  () => {
    page.current = 1;
    void loadMemberList();
  },
);
onBeforeUnmount(() => {
  clearTimeout(searchTimer);
  requestSequence++;
});
function selectAll() {
  selection.value = allSelected.value ? [] : memberRows.value.map((member) => member.id);
}
function selectMember(id: string) {
  selection.value = selection.value.includes(id)
    ? selection.value.filter((value) => value !== id)
    : [...selection.value, id];
}
function editMember(member: UserSummary | null) {
  editingMember.value = member;
  memberEditorVisible.value = true;
}
async function refreshMembers() {
  await Promise.all([load(), loadUsers()]);
}
function deleteMember(member: UserSummary) {
  const dialog = DialogPlugin.confirm({
    header: '删除成员',
    body:
      '确认删除 ' +
      (member.displayName || member.username) +
      '？账号将无法登录，历史业务关联会保留。',
    theme: 'danger',
    confirmBtn: '确认删除',
    cancelBtn: '取消',
    onConfirm: async () => {
      await adminUsersApi.remove(member.id);
      dialog.destroy();
      MessagePlugin.success('成员已删除');
      await refreshMembers();
    },
    onCancel: () => dialog.destroy(),
  });
}
async function loadRoles() {
  if (!authStore.hasPermission('system:role:read')) return;
  const all: RoleListItem[] = [];
  let current = 1,
    totalPages = 1;
  do {
    const result = await adminRolesApi.list({ page: current, pageSize: 100 });
    all.push(...result.items);
    totalPages = result.totalPages;
    current++;
  } while (current <= totalPages);
  roles.value = all;
}
async function createInvite() {
  if (!inviteForm.departmentId || !inviteForm.roleIds.length) {
    MessagePlugin.warning('请选择部门和至少一个角色');
    return;
  }
  inviteSaving.value = true;
  try {
    inviteResult.value = await adminInvitationsApi.create({ ...inviteForm });
    invitationHistory.value = await adminInvitationsApi.list();
  } finally {
    inviteSaving.value = false;
  }
}
async function copyInvite() {
  try {
    await navigator.clipboard.writeText(inviteLink.value);
    MessagePlugin.success('邀请链接已复制');
  } catch {
    MessagePlugin.warning('自动复制不可用，请选中链接手动复制');
  }
}
async function revokeInvite(id: string) {
  await adminInvitationsApi.revoke(id);
  if (inviteResult.value?.id === id) inviteResult.value = null;
  invitationHistory.value = await adminInvitationsApi.list();
  MessagePlugin.success('邀请已撤销');
}

onMounted(async () => {
  await Promise.all([load(), loadUsers(), loadRoles()]);
});
</script>

<template>
  <div class="doccrm-page admin-page">
    <AppPageHeader
      title="团队管理"
      description="管理企业成员、部门和权限"
      :breadcrumbs="[{ label: '系统管理' }, { label: '团队管理' }]"
    />
    <button
      class="team-mobile-picker"
      :aria-expanded="mobileTreeOpen"
      @click="mobileTreeOpen = !mobileTreeOpen"
    >
      <FolderIcon />{{ selectedDepartment?.name || '选择组织' }}<ChevronDownIcon />
    </button>
    <div class="team-layout">
      <aside
        class="team-card team-organizations"
        :class="{ 'is-open': mobileTreeOpen }"
        aria-label="组织架构"
      >
        <div class="team-card-head">
          <h2>组织架构</h2>
          <div class="tree-tools">
            <t-button
              variant="text"
              shape="square"
              aria-label="刷新团队管理"
              @click="refreshMembers"
              ><RefreshIcon /></t-button
            ><t-button
              v-if="canCreate"
              variant="text"
              shape="square"
              aria-label="新增组织"
              @click="openCreate()"
              ><AddIcon
            /></t-button>
          </div>
        </div>
        <div class="team-tree" :aria-busy="loading">
          <div v-if="!visibleRows.length" class="team-empty">
            {{ loading ? '正在加载组织…' : '尚未建立组织架构' }}
          </div>
          <div
            v-for="node in visibleRows"
            :key="node.id"
            class="tree-row"
            :class="{ selected: selectedId === node.id }"
            :style="{ paddingLeft: 12 + node.depth * 18 + 'px' }"
          >
            <button
              class="tree-expand"
              :aria-label="(collapsed.has(node.id) ? '展开' : '折叠') + node.name"
              :aria-expanded="node.children.length ? !collapsed.has(node.id) : undefined"
              :disabled="!node.children.length"
              @click="toggleNode(node.id)"
            >
              <ChevronRightIcon v-if="collapsed.has(node.id)" /><ChevronDownIcon
                v-else-if="node.children.length"
              />
            </button>
            <button
              class="tree-select"
              :aria-current="selectedId === node.id ? 'true' : undefined"
              @click="chooseDepartment(node.id)"
            >
              <UsergroupIcon v-if="node.type === 'TEAM'" /><FolderIcon v-else /><span
                class="tree-name"
                >{{ node.name }}<small v-if="node.status !== 'ACTIVE'">（停用）</small></span
              ><span class="tree-count">{{ node.memberCount }}</span>
            </button>
          </div>
        </div>
        <div v-if="selectedDepartment" class="organization-details">
          <div class="organization-details-title">
            {{ selectedDepartment.name
            }}<t-tag size="small" variant="light">{{
              departmentTypeLabels[selectedDepartment.type]
            }}</t-tag>
          </div>
          <p>{{ selectedDepartment.code }} · {{ entityStatusLabels[selectedDepartment.status] }}</p>
          <p>负责人：{{ selectedDepartment.leaderName || '未设置' }}</p>
          <div class="organization-actions">
            <t-button
              v-if="canCreate && selectedDepartment.type !== 'TEAM'"
              size="small"
              variant="outline"
              @click="openCreate(selectedDepartment)"
              >添加下级</t-button
            >
            <t-button
              v-if="canUpdate"
              size="small"
              variant="outline"
              @click="openEdit(selectedDepartment)"
              >编辑</t-button
            >
            <t-dropdown v-if="canUpdate || canDisable" trigger="click"
              ><t-button size="small" variant="text" aria-label="更多组织操作"
                ><MoreIcon /></t-button
              ><t-dropdown-menu>
                <t-dropdown-item
                  v-if="selectedDepartment.type === 'TEAM'"
                  @click="openMembers(selectedDepartment)"
                  >维护团队成员</t-dropdown-item
                >
                <t-dropdown-item v-if="canDisable" @click="toggleStatus(selectedDepartment)">{{
                  selectedDepartment.status === 'ACTIVE' ? '停用组织' : '启用组织'
                }}</t-dropdown-item>
                <t-dropdown-item v-if="canDisable" @click="removeDepartment(selectedDepartment)"
                  >删除组织</t-dropdown-item
                >
              </t-dropdown-menu></t-dropdown
            >
          </div>
        </div>
      </aside>
      <section class="team-card team-members" aria-label="成员管理">
        <div class="member-toolbar">
          <div class="member-heading">
            <h2>{{ selectedDepartment?.name || '可见成员' }}</h2>
            <span>{{ selectedDepartment?.memberCount ?? page.total }} 位成员</span>
          </div>
          <div class="member-filters">
            <t-input
              v-model="filter.q"
              clearable
              placeholder="搜索姓名、邮箱"
              aria-label="搜索成员"
              :maxlength="100"
              ><template #prefix-icon><SearchIcon /></template
            ></t-input>
            <t-select
              v-model="filter.roleId"
              clearable
              placeholder="全部角色"
              aria-label="角色筛选"
              :options="roleOptions"
            />
          </div>
        </div>
        <div v-if="selection.length" class="member-selection" role="status">
          已选择 {{ selection.length }} 位成员<t-button
            variant="text"
            size="small"
            @click="selection = []"
            >清除选择</t-button
          >
        </div>
        <div class="member-table-scroll" :aria-busy="memberListLoading">
          <table class="member-table">
            <thead>
              <tr>
                <th class="check-cell">
                  <input
                    type="checkbox"
                    aria-label="选择本页全部成员"
                    :checked="allSelected"
                    :indeterminate="selection.length > 0 && !allSelected"
                    @change="selectAll"
                  />
                </th>
                <th>成员</th>
                <th>部门</th>
                <th>角色</th>
                <th>密级</th>
                <th>状态</th>
                <th>最后活跃</th>
                <th class="operation-cell">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="member in memberRows" :key="member.id">
                <td class="check-cell">
                  <input
                    type="checkbox"
                    :aria-label="'选择' + (member.displayName || member.username)"
                    :checked="selection.includes(member.id)"
                    @change="selectMember(member.id)"
                  />
                </td>
                <td>
                  <div class="member-identity">
                    <span class="member-avatar" aria-hidden="true">{{
                      (member.displayName || member.username).slice(0, 1).toUpperCase()
                    }}</span>
                    <div>
                      <strong>{{ member.displayName || member.username }}</strong
                      ><span>{{ member.email }}</span>
                    </div>
                  </div>
                </td>
                <td>
                  <span>{{ member.primaryDepartment?.name || '未分配主部门' }}</span>
                  <div v-if="member.teams.length" class="member-teams">
                    {{ member.teams.map((team) => team.name).join('、') }}
                  </div>
                </td>
                <td>
                  <div class="member-roles">
                    <t-tag
                      v-for="role in member.roles"
                      :key="role.id"
                      size="small"
                      variant="light"
                      theme="primary"
                      >{{ role.name }}</t-tag
                    ><span v-if="!member.roles.length" class="team-muted">未分配角色</span>
                  </div>
                </td>
                <td class="team-muted">未配置</td>
                <td>
                  <span class="account-state" :class="{ enabled: member.status === 'ACTIVE' }"
                    ><i />{{ userStatusLabels[member.status] }}</span
                  >
                </td>
                <td>
                  <span>{{
                    member.lastLoginAt ? formatDateTime(member.lastLoginAt) : '尚未登录'
                  }}</span
                  ><small class="member-last-login">最后登录</small>
                </td>
                <td class="operation-cell">
                  <t-button
                    v-if="canEditMember"
                    variant="text"
                    shape="square"
                    :aria-label="'编辑' + (member.displayName || member.username)"
                    @click="editMember(member)"
                    ><EditIcon /></t-button
                  ><t-button
                    v-if="canDeleteMember && member.id !== authStore.user?.id"
                    variant="text"
                    shape="square"
                    theme="danger"
                    :aria-label="'删除' + (member.displayName || member.username)"
                    @click="deleteMember(member)"
                    ><DeleteIcon
                  /></t-button>
                </td>
              </tr>
            </tbody>
          </table>
          <div v-if="!memberRows.length" class="team-empty">
            {{
              !canReadMembers
                ? '当前账号没有查看成员的权限'
                : memberListLoading
                  ? '正在加载成员…'
                  : memberError
                    ? '成员加载失败，请刷新重试'
                    : '没有符合条件的成员'
            }}<t-button v-if="memberError" variant="text" @click="loadMemberList">重试</t-button>
          </div>
        </div>
        <div class="member-pagination">
          <span class="team-muted">{{
            selectedDepartment ? '包含下级组织，成员去重统计' : '当前授权范围内的成员'
          }}</span
          ><t-pagination
            :current="page.current"
            :page-size="page.size"
            :total="page.total"
            :page-size-options="[15, 30, 60]"
            size="small"
            @current-change="
              (value: number) => {
                page.current = value;
                loadMemberList();
              }
            "
            @page-size-change="
              (value: number) => {
                page.size = value;
                page.current = 1;
                loadMemberList();
              }
            "
          />
        </div>
      </section>
    </div>
    <TeamMemberDialog
      v-model:visible="memberEditorVisible"
      :member="editingMember"
      :department-id="selectedId"
      :departments="rows"
      :roles="roles"
      @changed="refreshMembers"
    />
    <t-dialog
      v-model:visible="inviteVisible"
      header="邀请成员"
      width="600px"
      :footer="false"
      @closed="inviteResult = null"
    >
      <p class="invite-note">
        每条链接仅可使用一次。受邀人需完成邮箱验证，注册申请仍需管理员审核。
      </p>
      <t-form :data="inviteForm" label-width="88px"
        ><t-form-item label="加入部门"
          ><t-select
            v-model="inviteForm.departmentId"
            :options="
              rows.filter((d) => d.status === 'ACTIVE').map((d) => ({ value: d.id, label: d.name }))
            "
            filterable /></t-form-item
        ><t-form-item label="允许角色"
          ><t-select
            v-model="inviteForm.roleIds"
            :options="inviteRoleOptions"
            multiple
            filterable /></t-form-item
        ><t-form-item label="有效期"
          ><t-select
            v-model="inviteForm.expiresInHours"
            :options="[
              { value: 1, label: '1 小时' },
              { value: 24, label: '1 天' },
              { value: 72, label: '3 天' },
              { value: 168, label: '7 天' },
            ]" /></t-form-item
      ></t-form>
      <t-button :loading="inviteSaving" @click="createInvite">生成邀请链接</t-button>
      <div v-if="inviteResult" class="invite-result">
        <t-input :value="inviteLink" readonly aria-label="生成的邀请链接" /><t-button
          variant="outline"
          @click="copyInvite"
          >复制链接</t-button
        >
        <p>有效至 {{ formatDateTime(inviteResult.expiresAt) }}</p>
      </div>
      <div v-if="invitationHistory.length" class="invite-history">
        <h3>最近的邀请</h3>
        <div v-for="invitation in invitationHistory" :key="invitation.id">
          <span
            >{{ rows.find((d) => d.id === invitation.departmentId)?.name || '原组织' }} ·
            {{ invitation.status
            }}<small>{{ formatDateTime(invitation.expiresAt) }} 到期</small></span
          ><t-button
            v-if="invitation.status === '可使用'"
            size="small"
            variant="text"
            theme="danger"
            @click="revokeInvite(invitation.id)"
            >撤销</t-button
          >
        </div>
      </div>
    </t-dialog>

    <t-dialog
      v-model:visible="departmentDialogVisible"
      :header="editingDepartment ? '编辑组织' : '新建组织'"
      width="620px"
      :confirm-btn="{ content: editingDepartment ? '保存' : '创建', loading: submitting }"
      cancel-btn="取消"
      @confirm="submitDepartment"
    >
      <t-form
        ref="formRef"
        :data="departmentForm"
        :rules="departmentRules"
        label-width="88px"
        class="admin-form"
      >
        <t-form-item v-if="editingDepartment" label="类型">
          <t-tag variant="light" theme="primary">
            {{ departmentTypeLabels[departmentForm.type] }}
          </t-tag>
        </t-form-item>
        <t-form-item v-else label="类型" name="type">
          <t-select
            v-model="departmentForm.type"
            :options="typeOptions"
            @change="handleTypeChange"
          />
        </t-form-item>
        <t-form-item v-if="departmentForm.type !== 'COMPANY'" label="上级组织" name="parentId">
          <t-select
            v-model="departmentForm.parentId"
            filterable
            placeholder="选择上级组织"
            :options="parentOptions"
          />
        </t-form-item>
        <t-form-item label="名称" name="name">
          <t-input v-model="departmentForm.name" placeholder="请输入组织名称" />
        </t-form-item>
        <t-form-item label="编码" name="code">
          <t-input v-model="departmentForm.code" placeholder="例如 SALES_EAST" />
        </t-form-item>
        <t-form-item label="负责人" name="leaderId">
          <t-select
            v-model="departmentForm.leaderId"
            clearable
            filterable
            placeholder="选择负责人"
            :options="userOptions"
          />
        </t-form-item>
        <t-form-item label="排序" name="sortOrder">
          <t-input-number v-model="departmentForm.sortOrder" :min="0" :max="9999" />
        </t-form-item>
        <t-form-item label="描述" name="description">
          <t-textarea
            v-model="departmentForm.description"
            :maxlength="500"
            placeholder="可选，描述组织职责"
          />
        </t-form-item>
      </t-form>
    </t-dialog>

    <t-dialog
      v-model:visible="memberDialogVisible"
      :header="memberTarget ? `${memberTarget.name} · 成员` : '组织成员'"
      width="760px"
      :footer="false"
    >
      <div v-if="memberTarget?.type === 'TEAM' && canUpdate" class="admin-member-toolbar">
        <t-select
          v-model="memberSelection"
          multiple
          filterable
          clearable
          placeholder="选择要加入团队的用户"
          :options="memberUserOptions"
          class="admin-member-toolbar__select"
        />
        <t-button
          theme="primary"
          :disabled="memberSelection.length === 0"
          :loading="memberLoading"
          @click="addMembers"
        >
          添加成员
        </t-button>
      </div>
      <t-alert
        v-else
        theme="info"
        :message="
          memberTarget?.type === 'TEAM'
            ? '当前账号只有查看权限，不能维护团队成员。'
            : '部门成员由用户主部门与下属团队成员汇总展示，可在用户管理中调整主部门。'
        "
        class="admin-member-alert"
      />

      <t-table
        row-key="id"
        :data="members"
        :loading="memberLoading"
        :columns="[
          { colKey: 'displayName', title: '姓名', width: 120 },
          { colKey: 'username', title: '用户名', width: 130 },
          { colKey: 'primaryDepartment', title: '主部门', width: 150 },
          { colKey: 'roles', title: '角色', width: 180 },
          { colKey: 'operations', title: '操作', width: 90 },
        ]"
        empty="暂无成员"
        max-height="420px"
      >
        <template #primaryDepartment="{ row }">
          {{ row.primaryDepartment?.name ?? '未分配' }}
        </template>
        <template #roles="{ row }">
          <span v-if="row.roles.length === 0">—</span>
          <t-space v-else size="4px" break-line>
            <t-tag v-for="role in row.roles" :key="role.id" size="small" variant="light">
              {{ role.name }}
            </t-tag>
          </t-space>
        </template>
        <template #operations="{ row }">
          <t-link
            v-if="memberTarget?.type === 'TEAM' && canUpdate"
            theme="danger"
            hover="color"
            @click="removeMember(row)"
          >
            移除
          </t-link>
          <span v-else class="doccrm-text-secondary">—</span>
        </template>
      </t-table>
      <div v-if="members.length > 0" class="admin-dialog-footnote">
        最后刷新：{{ formatDateTime(new Date().toISOString()) }}
      </div>
    </t-dialog>
  </div>
</template>

<style scoped>
.team-layout {
  display: grid;
  grid-template-columns: 330px minmax(0, 1fr);
  gap: 20px;
  align-items: start;
}
.team-card {
  min-width: 0;
  border: 1px solid var(--td-border-level-1-color);
  border-radius: 12px;
  background: var(--td-bg-color-container);
  overflow: hidden;
}
.team-card h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}
.team-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 16px 12px 20px;
}
.tree-tools {
  display: flex;
}
.team-tree {
  padding: 4px 8px 16px;
  max-height: 56vh;
  overflow: auto;
}
.tree-row {
  display: flex;
  min-height: 42px;
  border-radius: 6px;
  padding-right: 12px;
  margin: 3px 0;
}
.tree-row:hover {
  background: var(--td-bg-color-container-hover);
}
.tree-row.selected {
  background: var(--td-brand-color-light);
  color: var(--td-brand-color);
}
.tree-expand,
.tree-select {
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
  display: flex;
  align-items: center;
  padding: 0;
  font: inherit;
}
.tree-expand {
  width: 20px;
  flex-shrink: 0;
  justify-content: center;
}
.tree-expand:disabled {
  cursor: default;
}
.tree-select {
  gap: 8px;
  text-align: left;
  flex: 1;
  min-width: 0;
}
.tree-select > svg {
  flex-shrink: 0;
  font-size: 18px;
}
.tree-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
}
.tree-count {
  font-size: 12px;
  color: var(--td-text-color-secondary);
  font-variant-numeric: tabular-nums;
}
.organization-details {
  border-top: 1px solid var(--td-border-level-1-color);
  padding: 18px 20px;
}
.organization-details-title {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  font-weight: 600;
}
.organization-details p {
  font-size: 12px;
  color: var(--td-text-color-secondary);
  margin: 8px 0;
  overflow-wrap: anywhere;
}
.organization-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 14px;
}
.member-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 20px;
}
.member-heading {
  display: flex;
  align-items: center;
  gap: 12px;
}
.member-heading > span {
  color: var(--td-text-color-secondary);
  font-size: 13px;
  white-space: nowrap;
}
.member-filters {
  display: flex;
  gap: 12px;
}
.member-filters > :first-child {
  width: 230px;
}
.member-filters > :last-child {
  width: 150px;
}
.member-table-scroll {
  overflow-x: auto;
}
.member-table {
  width: 100%;
  min-width: 1060px;
  border-collapse: collapse;
  font-size: 14px;
}
.member-table th {
  color: var(--td-text-color-secondary);
  font-weight: 500;
  background: var(--td-bg-color-secondarycontainer);
  height: 44px;
  text-align: left;
  white-space: nowrap;
}
.member-table td {
  height: 76px;
  border-bottom: 1px solid var(--td-border-level-1-color);
}
.member-table th,
.member-table td {
  padding: 10px 12px;
}
.member-table tbody tr:hover {
  background: var(--td-bg-color-container-hover);
}
.member-table .check-cell {
  width: 36px;
  padding-left: 20px;
}
.check-cell input {
  accent-color: var(--td-brand-color);
  width: 15px;
  height: 15px;
  cursor: pointer;
}
.member-identity {
  display: flex;
  gap: 12px;
  align-items: center;
  min-width: 225px;
}
.member-avatar {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  flex-shrink: 0;
  color: var(--td-brand-color);
  background: var(--td-brand-color-light);
  font-weight: 600;
}
.member-identity strong {
  display: block;
  font-weight: 500;
}
.member-identity div > span,
.member-teams,
.member-last-login {
  display: block;
  color: var(--td-text-color-secondary);
  font-size: 12px;
  margin-top: 4px;
}
.member-roles {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  min-width: 90px;
  max-width: 180px;
}
.account-state {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  white-space: nowrap;
}
.account-state i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--td-gray-color-5);
}
.account-state.enabled i {
  background: var(--td-brand-color);
}
.member-table .operation-cell {
  position: sticky;
  right: 0;
  background: var(--td-bg-color-container);
  box-shadow: -4px 0 8px -6px rgba(0, 0, 0, 0.2);
  text-align: right;
  padding-right: 16px;
  white-space: nowrap;
}
.member-pagination {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 16px 20px;
  flex-wrap: wrap;
}
.member-pagination > :last-child {
  width: auto;
}
.team-muted {
  color: var(--td-text-color-secondary);
  font-size: 12px;
}
.member-selection {
  display: flex;
  align-items: center;
  gap: 12px;
  background: var(--td-brand-color-light);
  padding: 8px 20px;
  color: var(--td-brand-color);
}
.team-empty {
  padding: 60px 24px;
  text-align: center;
  color: var(--td-text-color-secondary);
}
.team-mobile-picker {
  display: none;
}
.invite-note {
  margin: 0 0 20px;
  color: var(--td-text-color-secondary);
  line-height: 1.7;
}
.invite-result {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  padding: 16px;
  background: var(--td-brand-color-light);
  border-radius: 8px;
  margin-top: 16px;
}
.invite-result > :first-child {
  flex: 1;
  min-width: 150px;
}
.invite-result p {
  width: 100%;
  font-size: 12px;
  margin: 0;
}
.invite-history {
  margin-top: 24px;
  max-height: 220px;
  overflow: auto;
}
.invite-history h3 {
  font-size: 14px;
}
.invite-history > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-top: 1px solid var(--td-border-level-1-color);
  padding: 10px 0;
}
.invite-history small {
  display: block;
  margin-top: 4px;
  color: var(--td-text-color-secondary);
}
@media (max-width: 1400px) {
  .team-layout {
    grid-template-columns: 300px minmax(0, 1fr);
  }
  .member-filters {
    width: 100%;
  }
  .member-filters > :first-child {
    flex: 1;
  }
}
@media (max-width: 800px) {
  .team-layout {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }
  .team-mobile-picker {
    display: flex;
    align-items: center;
    gap: 10px;
    border: 1px solid var(--td-border-level-1-color);
    background: var(--td-bg-color-container);
    border-radius: 8px;
    padding: 12px;
    margin-bottom: 12px;
    width: 100%;
    color: var(--td-text-color-primary);
    font: inherit;
  }
  .team-mobile-picker > :last-child {
    margin-left: auto;
  }
  .team-organizations {
    display: none;
  }
  .team-organizations.is-open {
    display: block;
  }
  .team-tree {
    max-height: 300px;
  }
  .member-toolbar {
    padding: 16px;
  }
  .member-filters {
    gap: 8px;
  }
  .member-filters > :last-child {
    width: 120px;
  }
  .member-pagination {
    padding: 16px;
  }
  .member-pagination > :last-child {
    width: 100%;
  }
}

.admin-page {
  padding-bottom: 24px;
}

.admin-dept-name {
  display: flex;
  gap: 6px;
  align-items: center;
  font-weight: 500;
}

.admin-dept-name__branch {
  color: var(--td-text-color-placeholder);
}

.admin-form {
  padding-top: 8px;
}

.admin-member-toolbar {
  display: flex;
  gap: 12px;
  margin-bottom: 16px;
}

.admin-member-toolbar__select {
  flex: 1;
}

.admin-member-alert {
  margin-bottom: 16px;
}

.admin-dialog-footnote {
  margin-top: 12px;
  font-size: var(--crm-font-caption);
  color: var(--td-text-color-placeholder);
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
