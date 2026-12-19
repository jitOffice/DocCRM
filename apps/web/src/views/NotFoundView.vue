<script setup lang="ts">
import { useRouter } from 'vue-router';

const router = useRouter();

function goHome(): void {
  void router.replace('/workspace');
}
</script>

<template>
  <div class="not-found">
    <div class="not-found__code">404</div>
    <h1>页面不存在</h1>
    <p>你访问的页面可能已被移除、重命名，或地址输入有误。</p>
    <t-button theme="primary" size="large" @click="goHome">返回工作台</t-button>
  </div>
</template>

<style scoped>
.not-found {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 100vh;
  padding: 48px;
  text-align: center;
  background: var(--td-bg-color-page);
}

.not-found__code {
  font-size: 112px;
  font-weight: 700;
  line-height: 1;
  color: var(--td-brand-color);
  letter-spacing: 4px;
}

.not-found h1 {
  margin: 20px 0 8px;
  font-size: var(--crm-font-title);
}

.not-found p {
  margin: 0 0 28px;
  color: var(--td-text-color-secondary);
}
</style>
