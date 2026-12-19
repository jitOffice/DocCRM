<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { Overview } from '@/services/closeout';

const props = defineProps<{ sections: Overview['sections'] }>();
const container = ref<HTMLElement | null>(null);
const columnCount = ref(1);
let observer: ResizeObserver | undefined;

const columns = computed(() => {
  const entries = Object.entries(props.sections);
  const count = Math.min(columnCount.value, entries.length);
  const result = Array.from({ length: count }, () => [] as typeof entries);

  // Desktop: move the shorter receivables-plan card below delivery projects to
  // fill the otherwise sparse fourth column, while preserving each column's
  // business order. Other breakpoints retain the original responsive grouping.
  if (count === 4) {
    const desktopOrder = [
      ['customer', 'contract', 'ticket'],
      ['lead', 'receipt', 'success'],
      ['opportunity'],
      ['quote', 'delivery', 'payment'],
    ];
    const byKind = new Map(entries.map((entry) => [entry[0], entry] as const));
    const assigned = new Set<string>();

    desktopOrder.forEach((kinds, index) => {
      kinds.forEach((kind) => {
        const entry = byKind.get(kind);
        if (entry) {
          result[index].push(entry);
          assigned.add(kind);
        }
      });
    });

    // Keep any future business sections visible without changing known card order.
    entries.forEach((entry, index) => {
      if (!assigned.has(entry[0])) result[index % count].push(entry);
    });
    return result;
  }

  entries.forEach((entry, index) => result[index % count].push(entry));
  return result;
});

function updateColumns(width: number) {
  // Measure available content width, so sidebar changes also trigger reflow.
  columnCount.value = width >= 1280 ? 4 : width >= 960 ? 3 : width >= 600 ? 2 : 1;
}

onMounted(() => {
  if (!container.value) return;
  updateColumns(container.value.clientWidth);
  observer = new ResizeObserver(([entry]) => {
    if (entry) updateColumns(entry.contentRect.width);
  });
  observer.observe(container.value);
});

onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
  <div
    ref="container"
    class="overview-masonry"
    :style="{ '--overview-columns': Math.max(columns.length, 1) }"
  >
    <div v-for="(column, index) in columns" :key="index" class="overview-masonry__column">
      <template v-for="[kind, section] in column" :key="kind">
        <slot :kind="kind" :section="section" />
      </template>
    </div>
  </div>
</template>

<style scoped>
.overview-masonry {
  display: grid;
  grid-template-columns: repeat(var(--overview-columns), minmax(0, 1fr));
  align-items: start;
  gap: 16px;
  margin-top: 20px;
  min-width: 0;
}
.overview-masonry__column {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
.overview-masonry__column > :deep(*) {
  flex: none;
  min-width: 0;
  max-width: 100%;
}
</style>
