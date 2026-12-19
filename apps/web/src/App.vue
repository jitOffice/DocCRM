<script setup lang="ts">
import { useAuthStore } from '@/stores/auth';
import AppErrorBoundary from '@/components/global/AppErrorBoundary.vue';

const authStore = useAuthStore();
</script>

<template>
  <AppErrorBoundary>
    <router-view v-if="authStore.initialized" />
    <div v-else class="app-boot">
      <t-loading size="large" text="正在初始化 DocCRM..." />
    </div>
  </AppErrorBoundary>
</template>
