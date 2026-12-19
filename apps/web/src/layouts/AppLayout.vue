<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { DialogPlugin, MessagePlugin } from 'tdesign-vue-next';
import AppSidebar from '@/components/crm/AppSidebar.vue';
import AppHeader from '@/components/crm/AppHeader.vue';
import { buildNavigationGroups } from '@/config/navigation';
import { useAuthStore } from '@/stores/auth';

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();

const collapsed = ref(false);
const mobile = ref(false);
const navigationVisible = ref(false);
let viewport: MediaQueryList | undefined;
const activeMenu = ref(route.path);

const pageTitle = computed(() => (route.meta.title as string | undefined) ?? '工作台');
const canAccessMenu = (permission: string): boolean =>
  authStore.isSystemAdmin || authStore.hasPermission(permission);

const navigationGroups = computed(() => buildNavigationGroups(canAccessMenu));

function syncActiveMenu(path: string): void {
  activeMenu.value = path.startsWith('/admin/roles/') ? '/admin/roles' : path;
}

watch(
  () => route.path,
  (path) => {
    syncActiveMenu(path);
    navigationVisible.value = false;
  },
  { immediate: true },
);

function syncCollapsedByViewport(): void {
  mobile.value = window.innerWidth <= 768;
  if (!mobile.value) navigationVisible.value = false;
}
function toggleNavigation(): void {
  if (mobile.value) navigationVisible.value = !navigationVisible.value;
  else collapsed.value = !collapsed.value;
}

onMounted(() => {
  syncCollapsedByViewport();
  collapsed.value = window.innerWidth < 1100;
  viewport = window.matchMedia('(max-width: 768px)');
  viewport.addEventListener('change', syncCollapsedByViewport);
});

onBeforeUnmount(() => {
  viewport?.removeEventListener('change', syncCollapsedByViewport);
});

function handleMenuChange(value: unknown): void {
  if (typeof value === 'string' && value !== route.path) {
    void router.push(value);
  }
}

function handleUserAction(value: unknown): void {
  const action =
    value && typeof value === 'object' && 'value' in value
      ? (value as { value?: unknown }).value
      : value;

  if (action !== 'logout') {
    return;
  }

  const dialog = DialogPlugin.confirm({
    header: '退出登录',
    body: '确认退出当前账号？退出后需要重新登录。',
    confirmBtn: '确认退出',
    cancelBtn: '取消',
    onConfirm: async () => {
      await authStore.logout();
      dialog.destroy();
      MessagePlugin.success('已退出登录');
      await router.replace({ name: 'login' });
    },
    onCancel: () => dialog.destroy(),
  });
}
</script>

<template>
  <t-layout class="app-layout" direction="horizontal">
    <AppSidebar
      v-if="!mobile"
      :collapsed="collapsed"
      :active-menu="activeMenu"
      :groups="navigationGroups"
      @navigate="handleMenuChange"
    />

    <t-drawer
      v-if="mobile"
      v-model:visible="navigationVisible"
      class="app-mobile-nav"
      placement="left"
      size="min(280px, 88vw)"
      header="导航菜单"
      :footer="false"
      :close-btn="true"
      ><AppSidebar
        :collapsed="false"
        :active-menu="activeMenu"
        :groups="navigationGroups"
        @navigate="handleMenuChange"
    /></t-drawer>
    <t-layout>
      <AppHeader
        :collapsed="mobile ? !navigationVisible : collapsed"
        :page-title="pageTitle"
        :display-name="authStore.user?.displayName || ''"
        @toggle="toggleNavigation"
        @user-action="handleUserAction"
      />

      <t-content class="app-content">
        <router-view />
      </t-content>
    </t-layout>
  </t-layout>
</template>
