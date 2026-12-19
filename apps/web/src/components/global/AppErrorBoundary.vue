<script setup lang="ts">
import { onErrorCaptured, ref } from 'vue';

const error = ref<Error | null>(null);

onErrorCaptured((err) => {
  const detail = err instanceof Error ? err : new Error(String(err));
  error.value = detail;
  // Never swallow the real cause: log it (with stack) so an opaque "render error" screen
  // can always be traced back to the underlying failure during development.
  if (import.meta.env.DEV) {
    console.error('[AppErrorBoundary] unhandled render/lifecycle error:', detail);
  }
  return false;
});

function reload(): void {
  window.location.reload();
}
</script>

<template>
  <t-empty
    v-if="error"
    type="fail"
    title="页面渲染异常"
    description="页面遇到未处理的错误，请刷新后重试。若问题持续出现，请联系系统管理员。"
  >
    <template #action>
      <t-button theme="primary" @click="reload">刷新页面</t-button>
    </template>
  </t-empty>
  <slot v-else />
</template>
