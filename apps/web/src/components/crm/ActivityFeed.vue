<script setup lang="ts">
import type { CrmRecord } from '@doccrm/shared';
import { CRM_LABELS } from '@doccrm/shared';
defineProps<{ items: CrmRecord[] }>();
</script>
<template>
  <div class="crm-activity">
    <article v-for="item in items" :key="item.id">
      <span
        class="crm-activity__icon"
        :class="{
          'crm-activity__icon--meeting': item.type === 'MEETING',
          'crm-activity__icon--visit': item.type === 'VISIT',
        }"
        >{{ CRM_LABELS[item.type || ''] || '跟进' }}</span
      >
      <div>
        <strong>{{ item.name }}</strong>
        <p>{{ item.content }}</p>
        <time>{{ new Date(item.occurredAt || item.createdAt).toLocaleString('zh-CN') }}</time>
      </div>
    </article>
  </div>
</template>
