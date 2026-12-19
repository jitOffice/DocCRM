<script setup lang="ts">
import type { OpportunityBoard, CrmRecord } from '@doccrm/shared';
import { CRM_LABELS } from '@doccrm/shared';
import { formatCurrency } from '@/utils/money';
import { formatDisplayDateTime } from '@/utils/display';
import StatusTag from './StatusTag.vue';
import EmptyState from './EmptyState.vue';
defineProps<{
  columns: OpportunityBoard['columns'];
  canUpdate: boolean;
  customerName: (id: unknown) => string;
}>();
defineEmits<{ open: [row: CrmRecord]; advance: [row: CrmRecord]; more: [stage: string] }>();
</script>
<template>
  <div class="opportunity-board" aria-label="商机阶段看板">
    <section v-for="column in columns" :key="column.stage" class="board-column">
      <header>
        <h3>{{ CRM_LABELS[column.stage] }}</h3>
        <span>{{ column.count }}</span>
      </header>
      <p class="board-column-total">{{ formatCurrency(column.amountCny, 'CNY') }}</p>
      <div class="board-cards">
        <article v-for="row in column.items" :key="row.id" class="board-card">
          <t-link @click="$emit('open', row)">{{ row.name }}</t-link>
          <p>{{ customerName(row.customerId) }}</p>
          <strong>{{ formatCurrency(row.amount, row.currency) }}</strong>
          <div class="board-card-meta">
            <StatusTag :status="row.riskLevel" /><span>{{
              row.expectedCloseDate ? formatDisplayDateTime(row.expectedCloseDate) : '未填预计成交日期'
            }}</span>
          </div>
          <t-button
            v-if="canUpdate && !['WON', 'LOST'].includes(row.stage || '')"
            size="small"
            variant="outline"
            @click="$emit('advance', row)"
            >推进阶段</t-button
          >
        </article>
        <EmptyState v-if="!column.count" title="暂无商机" /><t-button
          v-if="column.hasMore"
          variant="text"
          block
          @click="$emit('more', column.stage)"
          >查看该阶段全部 {{ column.count }} 条</t-button
        >
      </div>
    </section>
  </div>
  <p class="board-note">各阶段最多展示 20 张卡片；汇总金额仅计算人民币，其他币种保留在卡片中。</p>
</template>
<style scoped>
.opportunity-board {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 260px;
  gap: 16px;
  overflow-x: auto;
  padding: 0 20px 16px;
  max-width: 100%;
}
.board-column {
  display: flex;
  flex-direction: column;
  height: max(360px, calc(100vh - 340px));
  padding: 16px;
  background: var(--td-bg-color-page);
  border: 1px solid var(--td-border-level-2-color);
  border-radius: 10px;
  min-height: 280px;
}
.board-column header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.board-column h3 {
  font-size: 14px;
  margin: 0;
}
.board-column header > span {
  font-size: 12px;
  color: var(--td-text-color-secondary);
}
.board-column-total {
  font-size: 12px;
  color: var(--td-text-color-secondary);
  margin: 8px 0 16px;
}
.board-cards {
  min-height: 0;
  overflow-y: auto;
  padding-right: 4px;
  display: grid;
  gap: 12px;
  align-content: start;
}
.board-card {
  padding: 16px;
  border: 1px solid var(--td-border-level-2-color);
  border-radius: 8px;
  background: var(--td-bg-color-container);
}
.board-card :deep(.t-link) {
  font-weight: 600;
  line-height: 1.5;
}
.board-card p {
  font-size: 12px;
  color: var(--td-text-color-secondary);
  margin: 10px 0;
}
.board-card strong {
  font-size: 16px;
}
.board-card-meta {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  align-items: center;
  margin: 12px 0;
  font-size: 11px;
  color: var(--td-text-color-secondary);
}
.board-note {
  font-size: 12px;
  color: var(--td-text-color-secondary);
  margin: 0;
  padding: 0 20px 20px;
}
</style>
