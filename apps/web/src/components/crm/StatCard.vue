<script setup lang="ts">
import { ChartBarIcon } from 'tdesign-icons-vue-next';
import type { Component } from 'vue';
defineProps<{
  label: string;
  value: string | number;
  caption?: string;
  accent?: boolean;
  icon?: Component;
  tone?: 'blue' | 'cyan' | 'orange' | 'green';
}>();
</script>
<template>
  <article class="crm-stat" :class="[tone && 'crm-stat--' + tone, { 'crm-stat--accent': accent }]">
    <div class="crm-stat__head">
      <span>{{ label }}</span><span class="crm-stat__icon" aria-hidden="true"
        ><component :is="icon || ChartBarIcon"
      /></span>
    </div>
    <strong>{{ value }}</strong><small v-if="caption">{{ caption }}</small>
  </article>
</template>
