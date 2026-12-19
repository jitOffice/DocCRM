<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { crmApi } from '@/services/crm';
import { financeApi } from '@/services/finance';
type DocumentBusinessType = 'lead' | 'customer' | 'opportunity' | 'contract';
import LocalDocumentsPanel from '@/components/crm/LocalDocumentsPanel.vue';
import DocumentBindingsPanel from '@/components/crm/DocumentBindingsPanel.vue';
import RemoteRecordSelect from '@/components/crm/RemoteRecordSelect.vue';
import EmptyState from '@/components/crm/EmptyState.vue';
const route = useRoute(),
  auth = useAuthStore();
const tab = ref('local');
const options = computed(() =>
  [
    { value: 'customer', label: '客户' },
    { value: 'lead', label: '线索' },
    { value: 'opportunity', label: '商机' },
    { value: 'contract', label: '合同' },
  ].filter((item) => auth.hasPermission('crm:' + item.value + ':read')),
);
const kind = ref<DocumentBusinessType | ''>(
  (options.value[0]?.value as DocumentBusinessType) || '',
);
const businessId = ref('');
watch(kind, () => {
  businessId.value = '';
}, { flush: 'sync' });
watch(
  () => route.query.recordId,
  (id) => {
    if (id) tab.value = 'local';
  },
);
async function loadPage(q: string, page: number) {
  const resource = kind.value;
  if (!resource) return { items: [], total: 0 };
  const result =
    resource === 'contract'
      ? await financeApi.list('contract', { q: q || undefined, page, pageSize: 20 })
      : await crmApi.list(resource, { q: q || undefined, page, pageSize: 20 });
  return {
    items: result.items.map((row) => ({ value: row.id, label: row.name })),
    total: result.total,
  };
}
</script>
<template>
  <div class="doccrm-page">
    <AppPageHeader
      title="文档资料库"
      description="集中查阅本地资料与协同文档，核对原文、业务关联及版本记录。"
    />
    <t-card :bordered="false"
      ><t-tabs v-model="tab">
        <t-tab-panel value="local" label="本地资料"
          ><LocalDocumentsPanel
            :open-document-id="
              typeof route.query.recordId === 'string' ? route.query.recordId : undefined
            "
        /></t-tab-panel>
        <t-tab-panel value="collaborative" label="协同文档">
          <div v-if="options.length" class="library-business-filter">
            <t-select
              v-model="kind"
              :options="options"
              placeholder="业务类型"
              aria-label="协同文档业务类型"
            /><RemoteRecordSelect
              v-if="kind"
              v-model="businessId"
              :scope-key="kind"
              :load-page="loadPage"
              placeholder="搜索并选择有权限的业务记录"
            />
          </div>
          <DocumentBindingsPanel
            v-if="tab === 'collaborative' && kind && businessId"
            :key="kind + businessId"
            :business-type="kind"
            :business-id="businessId"
            :can-manage="auth.hasPermission('crm:' + kind + ':update')"
            :show-local-documents="false"
          />
          <EmptyState
            v-else
            title="按业务查阅协同文档"
            :description="
              options.length
                ? '选择客户、线索、商机或合同，查看其真实文档关联与正文历史。'
                : '当前账号尚未获得业务记录访问权限，请联系管理员。'
            "
          />
        </t-tab-panel> </t-tabs
    ></t-card>
  </div>
</template>
<style scoped>
.library-business-filter {
  display: grid;
  grid-template-columns: 160px minmax(0, 1fr);
  gap: var(--crm-space-3);
  margin: 20px 0;
}
.library-business-filter > * {
  min-width: 0;
}
@media (max-width: 600px) {
  .library-business-filter {
    grid-template-columns: minmax(0, 1fr);
  }
}

.library-business-filter {
  padding: 18px;
  background: var(--crm-neutral-soft);
  border: 1px solid var(--td-border-level-1-color);
  border-radius: var(--crm-radius-control);
}
:deep(.t-tabs__nav-item) {
  min-height: 48px;
}
</style>
