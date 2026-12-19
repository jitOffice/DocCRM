<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { navigationGroupForPath } from '@/config/navigation';
interface Breadcrumb {
  label: string;
  to?: string;
}

const props = withDefaults(
  defineProps<{
    title: string;
    description?: string;
    breadcrumbs?: Breadcrumb[];
  }>(),
  {
    description: '',
    breadcrumbs: () => [],
  },
);
const route = useRoute();
const group = computed(() => navigationGroupForPath(route.path));
const trail = computed(() =>
  props.breadcrumbs.length
    ? props.breadcrumbs
    : [{ label: group.value }, { label: String(route.meta.title || props.title) }],
);
</script>

<template>
  <div class="page-header">
    <div class="page-header__main">
      <t-breadcrumb v-if="trail.length > 0" class="page-header__breadcrumb">
        <t-breadcrumb-item v-for="item in trail" :key="item.label" :to="item.to">
          {{ item.label }}
        </t-breadcrumb-item>
      </t-breadcrumb>
      <h1 class="page-header__title">{{ title }}</h1>
      <p v-if="description" class="page-header__description">{{ description }}</p>
    </div>
    <div v-if="$slots.actions" class="page-header__actions">
      <slot name="actions" />
    </div>
  </div>
</template>

<style scoped>
.page-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 24px;
  margin-bottom: 20px;
}

.page-header__main {
  min-width: 0;
}

.page-header__breadcrumb {
  margin-bottom: 8px;
}

.page-header__title {
  margin: 0;
  font-size: 24px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--td-text-color-primary);
}

.page-header__description {
  margin: 6px 0 0;
  color: var(--td-text-color-secondary);
}

.page-header__actions {
  display: flex;
  flex-shrink: 0;
  gap: 8px;
  align-items: center;
}
@media (max-width: 768px) {
  .page-header {
    flex-direction: column;
    gap: 16px;
  }
  .page-header__actions {
    flex-wrap: wrap;
    width: 100%;
  }
  .page-header__actions > .t-space {
    flex-wrap: wrap;
  }
  .page-header__title {
    overflow-wrap: anywhere;
  }
}

.page-header {
  align-items: center;
  gap: 20px;
  margin-bottom: var(--crm-section-gap);
}
.page-header__breadcrumb {
  font-size: 12px;
}
.page-header__title {
  font-weight: 650;
  letter-spacing: -0.02em;
}
.page-header__description {
  font-size: 13px;
  line-height: 1.7;
}
.page-header__actions {
  flex-wrap: wrap;
  justify-content: flex-end;
}
@media (max-width: 768px) {
  .page-header {
    align-items: stretch;
  }
  .page-header__actions {
    justify-content: flex-start;
  }
}
</style>
