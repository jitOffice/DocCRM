<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    status: 'up' | 'down' | 'ok' | 'degraded' | 'unknown';
    label?: string;
  }>(),
  {
    label: '',
  },
);

const theme = computed(() => {
  switch (props.status) {
    case 'up':
    case 'ok':
      return 'success';
    case 'degraded':
      return 'warning';
    case 'down':
      return 'danger';
    default:
      return 'default';
  }
});

const defaultLabel = computed(() => {
  switch (props.status) {
    case 'up':
      return '正常';
    case 'down':
      return '异常';
    case 'ok':
      return '正常';
    case 'degraded':
      return '降级';
    default:
      return '未知';
  }
});
</script>

<template>
  <t-tag :theme="theme" variant="light" size="small">
    {{ label || defaultLabel }}
  </t-tag>
</template>
