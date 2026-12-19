import { describe, expect, it } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import { routes } from '@/router/routes';

function createTestRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes,
  });
}

describe('router', () => {
  it('loads the login route', async () => {
    const router = createTestRouter();
    await router.push('/login');
    await router.isReady();

    expect(router.currentRoute.value.name).toBe('login');
    expect(router.currentRoute.value.meta.title).toBe('登录');
  });

  it('loads the public invitation registration route', async () => {
    const router = createTestRouter();
    await router.push('/register');
    await router.isReady();

    expect(router.currentRoute.value.name).toBe('register');
    expect(router.currentRoute.value.meta.requiresAuth).toBe(false);
  });

  it('resolves the workspace route inside the authenticated layout', () => {
    const router = createTestRouter();
    const workspace = router.getRoutes().find((route) => route.name === 'workspace');

    expect(workspace).toBeDefined();
    expect(workspace?.path).toBe('/workspace');
    expect(workspace?.meta.requiresAuth).toBe(true);
  });

  it('guards administration routes with explicit function permissions', () => {
    const router = createTestRouter();
    const users = router.getRoutes().find((route) => route.name === 'admin-users');
    const audit = router.getRoutes().find((route) => route.name === 'admin-audit-logs');

    expect(users?.meta.permission).toBe('system:user:read');
    expect(audit?.meta.permission).toBe('system:audit:read');
  });

  it('falls back to the 404 route for unknown paths', async () => {
    const router = createTestRouter();
    await router.push('/this-route-does-not-exist');
    await router.isReady();

    expect(router.currentRoute.value.name).toBe('not-found');
  });
});
