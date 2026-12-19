<script setup lang="ts">
defineProps<{
  title: string;
  updatedAt?: string;
}>();
</script>

<template>
  <section class="crm-detail-header">
    <div class="crm-detail-header__identity">
      <div class="crm-detail-header__primary">
        <strong class="crm-detail-header__name">{{ title }}</strong>
        <div v-if="$slots.status" class="crm-detail-header__status">
          <slot name="status" />
        </div>
      </div>
      <div class="crm-detail-header__meta">
        <span v-if="updatedAt" class="crm-detail-header__updated">最近更新：{{ updatedAt }}</span>
        <slot name="meta" />
      </div>
    </div>

    <div class="crm-detail-header__divider" aria-hidden="true" />

    <div class="crm-detail-header__actions">
      <slot />
    </div>
  </section>
</template>
