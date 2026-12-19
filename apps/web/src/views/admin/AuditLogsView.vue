<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { SearchIcon, RefreshIcon } from 'tdesign-icons-vue-next';
import type { AuditLogItem, AuditResult } from '@doccrm/shared';
import { adminAuditApi } from '@/services/admin';
import { auditResultLabels, formatAction, formatDateTime, normalizeActionFilter } from '@/utils/format';
import { displayResourceType, presentAuditMetadata } from '@/utils/display';

const loading = ref(false);
const logs = ref<AuditLogItem[]>([]);
const pagination = reactive({ page: 1, pageSize: 20, total: 0 });
const filters = reactive({
  keyword: '',
  action: '',
  result: '' as AuditResult | '',
  resourceType: '',
});
const dateRange = ref<string[]>([]);
const detailVisible = ref(false);
const detail = ref<AuditLogItem | null>(null);

const metadataEntries = computed(() => presentAuditMetadata(detail.value?.metadata));

async function load(): Promise<void> {
  loading.value = true;

  try {
    const result = await adminAuditApi.list({
      page: pagination.page,
      pageSize: pagination.pageSize,
      keyword: filters.keyword || undefined,
      action: filters.action ? normalizeActionFilter(filters.action) : undefined,
      result: filters.result || undefined,
      resourceType: filters.resourceType || undefined,
      from: dateRange.value[0] || undefined,
      to: dateRange.value[1] || undefined,
    });
    logs.value = result.items;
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
  filters.keyword = '';
  filters.action = '';
  filters.result = '';
  filters.resourceType = '';
  dateRange.value = [];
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

function openDetail(log: AuditLogItem): void {
  detail.value = log;
  detailVisible.value = true;
}

onMounted(load);
</script>

<template>
  <div class="doccrm-page admin-page">
    <AppPageHeader
      title="操作审计"
      description="记录关键管理操作的执行人员、业务对象、处理结果和变更内容。"
      :breadcrumbs="[{ label: '系统管理' }, { label: '操作审计' }]"
    >
      <template #actions>
        <t-button variant="outline" :loading="loading" @click="load">
          <template #icon><RefreshIcon /></template>
          刷新
        </t-button>
      </template>
    </AppPageHeader>

    <t-card class="admin-filter">
      <t-form :data="filters" layout="inline" label-width="0">
        <t-form-item>
          <t-input
            v-model="filters.keyword"
            clearable
            placeholder="搜索操作摘要或操作人"
            class="admin-filter__search"
            @enter="search"
          >
            <template #prefix-icon><SearchIcon /></template>
          </t-input>
        </t-form-item>
        <t-form-item>
          <t-input
            v-model="filters.action"
            clearable
            placeholder="操作名称（例如：创建客户）"
            class="admin-filter__select"
          />
        </t-form-item>
        <t-form-item>
          <t-select
            v-model="filters.result"
            clearable
            placeholder="结果"
            class="admin-filter__narrow"
            :options="[
              { label: '成功', value: 'SUCCESS' },
              { label: '失败', value: 'FAILURE' },
            ]"
          />
        </t-form-item>
        <t-form-item>
          <t-select
            v-model="filters.resourceType"
            clearable
            placeholder="业务对象"
            class="admin-filter__narrow"
            :options="[
              { label: '客户', value: 'customer' },
              { label: '联系人', value: 'contact' },
              { label: '线索', value: 'lead' },
              { label: '商机', value: 'opportunity' },
              { label: '任务', value: 'task' },
              { label: '跟进记录', value: 'activity' },
              { label: '报价', value: 'quote' },
              { label: '合同', value: 'contract' },
              { label: '应收计划', value: 'payment' },
              { label: '交付项目', value: 'delivery' },
              { label: '服务工单', value: 'ticket' },
              { label: '用户', value: 'user' },
              { label: '组织', value: 'department' },
              { label: '角色', value: 'role' },
              { label: '业务文档', value: 'document' },
            ]"
          />
        </t-form-item>
        <t-form-item>
          <t-date-range-picker
            v-model="dateRange"
            clearable
            :placeholder="['开始日期', '结束日期']"
            class="admin-filter__date"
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
        :data="logs"
        :loading="loading"
        table-layout="fixed"
        :columns="[
          { colKey: 'createdAt', title: '时间', width: 140 },
          { colKey: 'actor', title: '操作者', width: 130 },
          { colKey: 'action', title: '操作类型', width: 120 },
          { colKey: 'resource', title: '操作对象', width: 160 },
          { colKey: 'summary', title: '摘要', minWidth: 180 },
          { colKey: 'result', title: '结果', width: 75 },
          { colKey: 'operations', title: '操作', width: 70, fixed: 'right' },
        ]"
        empty="暂无审计记录"
      >
        <template #createdAt="{ row }">
          {{ formatDateTime(row.createdAt) }}
        </template>
        <template #actor="{ row }">
          <div class="audit-actor">
            <span>{{ row.actor?.displayName ?? '系统' }}</span>
            <span class="audit-actor__email">{{ row.actor?.email ?? '—' }}</span>
          </div>
        </template>
        <template #action="{ row }">
          {{ formatAction(row.action) }}
        </template>
        <template #resource="{ row }">
          <div class="audit-resource">
            <span>{{ displayResourceType(row.resourceType) }}</span>
          </div>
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
        <template #operations="{ row }">
          <t-link theme="primary" hover="color" @click="openDetail(row)">详情</t-link>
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

    <t-dialog v-model:visible="detailVisible" header="审计详情" width="720px" :footer="false">
      <template v-if="detail">
        <t-descriptions :column="2" bordered size="small">
          <t-descriptions-item label="操作时间">
            {{ formatDateTime(detail.createdAt) }}
          </t-descriptions-item>
          <t-descriptions-item label="操作结果">
            <t-tag
              :theme="detail.result === 'SUCCESS' ? 'success' : 'danger'"
              variant="light"
              size="small"
            >
              {{ auditResultLabels[detail.result] }}
            </t-tag>
          </t-descriptions-item>
          <t-descriptions-item label="操作者">
            {{ detail.actor ? `${detail.actor.displayName}（${detail.actor.email}）` : '系统' }}
          </t-descriptions-item>
          <t-descriptions-item label="操作类型">
            {{ formatAction(detail.action) }}
          </t-descriptions-item>
          <t-descriptions-item label="业务对象">
            {{ displayResourceType(detail.resourceType) }}
          </t-descriptions-item>
          <t-descriptions-item label="摘要" :span="2">
            {{ detail.summary || '—' }}
          </t-descriptions-item>
        </t-descriptions>

        <div class="audit-metadata">
          <h4>变更内容</h4>
          <dl v-if="metadataEntries.length" class="audit-metadata__list">
            <div v-for="(entry, index) in metadataEntries" :key="entry.label + '-' + index">
              <dt>{{ entry.label }}</dt>
              <dd>{{ entry.value }}</dd>
            </div>
          </dl>
          <p v-else class="doccrm-text-secondary">没有可展示的业务变更内容。</p>
        </div>
      </template>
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

.admin-filter__search {
  width: 250px;
}

.admin-filter__select {
  width: 160px;
}

.admin-filter__narrow {
  width: 120px;
}

.admin-filter__date {
  width: 260px;
}

.audit-actor,
.audit-resource {
  display: flex;
  flex-direction: column;
  line-height: 1.35;
}

.audit-actor__email,
.audit-resource__id {
  font-size: var(--crm-font-caption);
  color: var(--td-text-color-placeholder);
  word-break: break-all;
}

.audit-trace {
  font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  font-size: var(--crm-font-caption);
  color: var(--td-text-color-secondary);
}

.admin-pagination {
  display: flex;
  justify-content: flex-end;
  padding-top: 16px;
}

.audit-metadata {
  margin-top: 20px;
}

.audit-metadata h4 {
  margin: 0 0 8px;
  font-size: var(--crm-font-body);
}

.audit-metadata__list {
  display: grid;
  gap: 10px;
  margin: 0;
}
.audit-metadata__list > div {
  display: grid;
  grid-template-columns: 130px minmax(0, 1fr);
  gap: 12px;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--td-bg-color-page);
}
.audit-metadata__list dt {
  color: var(--td-text-color-secondary);
}
.audit-metadata__list dd {
  margin: 0;
  overflow-wrap: anywhere;
  color: var(--td-text-color-primary);
}

@media (max-width: 1366px) {
  .admin-filter__search {
    width: 220px;
  }

  .admin-filter__date {
    width: 230px;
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
