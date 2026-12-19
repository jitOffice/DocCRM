<script setup lang="ts">
const visible = defineModel<boolean>('visible');
defineProps<{ title: string; description: string; busy?: boolean }>();
defineEmits<{ confirm: [] }>();
</script>
<template>
  <t-dialog
    v-model:visible="visible"
    :header="title"
    :body="description"
    theme="warning"
    :confirm-btn="{ content: '确认操作', loading: busy }"
    @confirm="$emit('confirm')"
  />
</template>
