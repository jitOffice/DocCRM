<script setup lang="ts">
const visible = defineModel<boolean>('visible');
defineProps<{ title: string }>();
</script>
<template>
  <t-drawer
    v-model:visible="visible"
    class="crm-detail-drawer"
    :header="false"
    size="min(880px, 100vw)"
    :footer="false"
    :close-btn="true"
    :close-on-esc-keydown="true"
    ><slot v-if="visible"
  /></t-drawer>
</template>
