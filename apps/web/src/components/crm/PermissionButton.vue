<script setup lang="ts">
import { useAuthStore } from '@/stores/auth';
defineProps<{ permission: string }>();
const auth = useAuthStore();
</script>
<template>
  <t-button v-if="auth.hasPermission(permission)" v-bind="$attrs"><slot /></t-button>
</template>
