<script setup lang="ts">
import { computed } from 'vue';
import { DELIVERY_LABELS } from '@/services/delivery';
import { TICKET_LABELS } from '@/services/tickets';
import { SUCCESS_LABELS } from '@/services/customer-success';
import { CRM_LABELS } from '@doccrm/shared';
const p = defineProps<{ status?: string | null }>();
const theme = computed(() =>
  ['WON', 'COMPLETED', 'ACTIVE', 'QUALIFIED', 'SIGNED', 'ACCEPTED', 'PAID', 'RECEIVED'].includes(
    p.status || '',
  )
    ? 'success'
    : ['LOST', 'INVALID', 'HIGH', 'OVERDUE', 'REJECTED', 'VOID'].includes(p.status || '')
      ? 'danger'
      : ['CONVERTED', 'CANCELLED', 'INACTIVE', 'EXPIRED', 'REVERSED'].includes(p.status || '')
        ? 'default'
        : ['MEDIUM', 'PENDING', 'AT_RISK', 'WAITING'].includes(p.status || '')
          ? 'warning'
          : 'primary',
);
</script>
<template>
  <t-tag :theme="theme" variant="light" size="small">{{
    CRM_LABELS[status || ''] ||
    DELIVERY_LABELS[status || ''] ||
    TICKET_LABELS[status || ''] ||
    SUCCESS_LABELS[status || ''] ||
    (status ? '状态待确认' : '—')
  }}</t-tag>
</template>
