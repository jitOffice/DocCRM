<script setup lang="ts">
import { SearchIcon } from 'tdesign-icons-vue-next';
const model = defineModel<string>();
defineProps<{ placeholder?: string }>();
defineEmits<{ search: [] }>();
</script>
<template>
  <t-input
    v-model="model"
    :aria-label="placeholder || '搜索业务记录'"
    clearable
    :placeholder="placeholder || '搜索业务记录'"
    @enter="$emit('search')"
    @clear="$emit('search')"
    ><template #prefix-icon><SearchIcon /></template
  ></t-input>
</template>
