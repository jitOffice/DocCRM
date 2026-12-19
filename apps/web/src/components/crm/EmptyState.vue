<script setup lang="ts">
import { FileSearchIcon } from 'tdesign-icons-vue-next';
defineProps<{ title?: string; description?: string }>();
</script>
<template>
  <div class="crm-empty">
    <span class="crm-empty__symbol" aria-hidden="true"><FileSearchIcon /></span
    ><strong>{{ title || '还没有业务记录' }}</strong>
    <p>{{ description || '新建第一条记录，开始沉淀客户与业务信息。' }}</p>
    <slot />
  </div>
</template>
