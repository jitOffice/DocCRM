import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { pinia } from '@/stores';
import { routes } from './routes';

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  scrollBehavior: () => ({ top: 0 }),
});

router.beforeEach(async (to) => {
  const authStore = useAuthStore(pinia);

  document.title = to.meta.title ? `${to.meta.title} | DocCRM` : 'DocCRM 智联客户平台';

  if (!authStore.initialized) {
    await authStore.initialize();
  }

  const requiresAuth = to.matched.some((record) => record.meta.requiresAuth);

  if (requiresAuth && !authStore.isAuthenticated) {
    return {
      name: 'login',
      query: { redirect: to.fullPath },
    };
  }

  if ((to.name === 'login' || to.name === 'register') && authStore.isAuthenticated) {
    return { name: 'workspace' };
  }

  const permission = to.matched
    .map((record) => record.meta.permission)
    .find((value): value is string => Boolean(value));

  if (permission && !authStore.isSystemAdmin && !authStore.hasPermission(permission)) {
    return { name: 'workspace' };
  }

  return true;
});

export default router;
