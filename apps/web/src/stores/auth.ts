import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import type { AuthUser, CurrentUserProfile, LoginRequest } from '@doccrm/shared';
import { authApi } from '@/services/auth';
import { tokenHolder } from '@/services/token';

export const useAuthStore = defineStore('auth', () => {
  const user = ref<AuthUser | null>(null);
  const profile = ref<CurrentUserProfile | null>(null);
  const initialized = ref(false);
  const loading = ref(false);
  const lastError = ref<string | null>(null);

  let initializationPromise: Promise<void> | null = null;

  const isAuthenticated = computed(() => user.value !== null);
  const permissions = computed(() => profile.value?.permissions ?? []);
  const roles = computed(() => profile.value?.roles ?? []);
  const dataScopes = computed(() => profile.value?.dataScopes ?? []);
  const isSystemAdmin = computed(() => roles.value.some((role) => role.code === 'SYS_ADMIN'));

  function hasPermission(code: string): boolean {
    return profile.value?.permissions.includes(code) ?? false;
  }

  async function loadProfile(): Promise<CurrentUserProfile> {
    const current = await authApi.me();
    profile.value = current;
    user.value = current;
    return current;
  }

  async function initialize(): Promise<void> {
    if (initialized.value) {
      return;
    }

    if (initializationPromise) {
      return initializationPromise;
    }

    initializationPromise = (async () => {
      try {
        const session = await authApi.refresh();
        tokenHolder.set(session.accessToken);
        user.value = session.user;
        await loadProfile();
        lastError.value = null;
      } catch {
        clearSession();
      } finally {
        initialized.value = true;
        initializationPromise = null;
      }
    })();

    return initializationPromise;
  }

  async function login(credentials: LoginRequest): Promise<AuthUser> {
    loading.value = true;
    lastError.value = null;

    try {
      const session = await authApi.login(credentials);
      tokenHolder.set(session.accessToken);
      user.value = session.user;
      await loadProfile();
      return session.user;
    } catch (error) {
      clearSession();
      lastError.value = error instanceof Error ? error.message : '登录失败';
      throw error;
    } finally {
      loading.value = false;
    }
  }

  async function logout(): Promise<void> {
    try {
      if (tokenHolder.get()) {
        await authApi.logout();
      }
    } catch {
      // The local session is cleared even when the server is unreachable.
    } finally {
      clearSession();
    }
  }

  function clearSession(): void {
    tokenHolder.clear();
    user.value = null;
    profile.value = null;
    lastError.value = null;
  }

  return {
    user,
    profile,
    initialized,
    loading,
    lastError,
    isAuthenticated,
    permissions,
    roles,
    dataScopes,
    isSystemAdmin,
    hasPermission,
    loadProfile,
    initialize,
    login,
    logout,
    clearSession,
  };
});
