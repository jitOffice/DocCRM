<script setup lang="ts">
const visible = defineModel<boolean>('visible');
withDefaults(
  defineProps<{
    title: string;
    busy?: boolean;
    width?: string;
    confirmText?: string;
    dialogClass?: string;
  }>(),
  { width: '720px', confirmText: '保存', dialogClass: '' },
);
defineEmits<{ confirm: [] }>();
</script>
<template>
  <t-dialog
    v-model:visible="visible"
    :class="dialogClass"
    placement="center"
    :prevent-scroll-through="true"
    :header="title"
    :width="`min(${width}, calc(100vw - 24px))`"
    :close-on-overlay-click="false"
    :confirm-btn="{ content: confirmText, loading: busy }"
    :cancel-btn="{ content: '取消', disabled: busy }"
    :close-btn="!busy"
    :close-on-esc-keydown="!busy"
    @confirm="$emit('confirm')"
    ><slot
  /></t-dialog>
</template>
