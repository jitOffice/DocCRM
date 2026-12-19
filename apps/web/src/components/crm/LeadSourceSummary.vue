<script setup lang="ts">
import { computed } from 'vue';
import type { LeadSourceStats } from '@doccrm/shared';
import { displayLeadSource } from '@/utils/display';
const props = defineProps<{ data: LeadSourceStats }>();
const max = computed(() => Math.max(1, ...props.data.items.map((r) => r.count)));
</script>
<template>
  <div class="lead-source-summary">
    <t-collapse
      ><t-collapse-panel value="sources" :header="'线索来源统计 · ' + data.total + ' 条'"
        ><div
          v-for="row in data.items"
          :key="row.source + String(!!row.isOther)"
          class="source-row"
        >
          <span>{{ displayLeadSource(row.source) }}</span>
          <div class="source-track"><i :style="{ width: (row.count / max) * 100 + '%' }" /></div>
          <strong>{{ row.count }}</strong><span>已转化 {{ row.convertedCount }}</span>
        </div>
        <p v-if="!data.items.length" class="doccrm-text-secondary">
          当前筛选和授权范围内暂无线索。
        </p></t-collapse-panel
      ></t-collapse
    >
  </div>
</template>
<style scoped>
.lead-source-summary {
  padding: 0 20px 20px;
}
.source-row {
  display: grid;
  grid-template-columns: 140px minmax(100px, 1fr) 60px 100px;
  gap: 16px;
  align-items: center;
  padding: 10px 0;
  font-size: 13px;
}
.source-row > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.source-track {
  height: 8px;
  background: var(--td-bg-color-page);
  border-radius: 8px;
}
.source-track i {
  display: block;
  height: 100%;
  border-radius: 8px;
  background: var(--td-brand-color);
}
.source-row strong {
  text-align: right;
}
.source-row > span:last-child {
  color: var(--td-text-color-secondary);
}
</style>
