<script setup lang="ts">
import { formatDisplayDateTime } from '@/utils/display';
defineProps<{ items: Array<{ id: string; title: string; time: string; description?: string }> }>();
</script>
<template>
  <div class="crm-timeline">
    <article v-for="item in items" :key="item.id">
      <i />
      <div>
        <strong>{{ item.title }}</strong>
        <p>{{ item.description }}</p>
        <time>{{ formatDisplayDateTime(item.time) }}</time>
      </div>
    </article>
  </div>
</template>
