<script setup lang="ts">
defineProps<{ message: string }>();
defineEmits<{ retry: [] }>();
</script>
<template>
  <t-alert theme="error" :message="message"
    ><template #operation><t-link @click="$emit('retry')">重新加载</t-link></template></t-alert
  >
</template>
