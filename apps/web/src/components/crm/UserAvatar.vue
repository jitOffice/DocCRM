<script setup lang="ts">
defineProps<{ name: string }>();
</script>
<template>
  <span class="crm-avatar"
    ><t-avatar size="28px">{{ name.slice(0, 1) }}</t-avatar
    ><span>{{ name }}</span></span
  >
</template>
