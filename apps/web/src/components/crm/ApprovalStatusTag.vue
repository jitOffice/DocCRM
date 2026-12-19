<script setup lang="ts">
import { computed } from 'vue';
import { approvalLabels } from '@/services/approvals';
const props = defineProps<{ status: string }>();
const theme = computed(() =>
  props.status === 'APPROVED'
    ? 'success'
    : props.status === 'REJECTED'
      ? 'danger'
      : props.status === 'PENDING'
        ? 'warning'
        : 'default',
);
</script>
<template>
  <t-tag :theme="theme" variant="light" size="small">{{ approvalLabels[status] || status }}</t-tag>
</template>
