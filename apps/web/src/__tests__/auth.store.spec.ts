import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { AuthTokenData, AuthUser, CurrentUserProfile } from '@doccrm/shared';
import { authApi } from '@/services/auth';
import { tokenHolder } from '@/services/token';
import { useAuthStore } from '@/stores/auth';

vi.mock('@/services/auth', () => ({
  authApi: {
    login: vi.fn(),
    refresh: vi.fn(),
    logout: vi.fn(),
    me: vi.fn(),
  },
}));

const user: AuthUser = {
  id: 'user-1',
  username: 'admin',
  email: 'admin@doccrm.com',
  displayName: '系统管理员',
  phone: null,
  status: 'ACTIVE',
  primaryDepartmentId: null,
  lastLoginAt: null,
  createdAt: '2026-11-13T00:00:00.000Z',
};

const profile: CurrentUserProfile = {
  ...user,
  primaryDepartment: null,
  teams: [],
  roles: [{ id: 'role-1', code: 'SYS_ADMIN', name: '系统管理员', isSystem: true }],
  permissions: ['system:user:read'],
  dataScopes: [],
};

const session: AuthTokenData = {
  accessToken: 'access-token',
  tokenType: 'Bearer',
  expiresIn: 900,
  user,
};

describe('auth store', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    tokenHolder.clear();
    vi.clearAllMocks();
    vi.mocked(authApi.me).mockResolvedValue(profile);
  });

  it('stores user, token and authorization profile after a successful login', async () => {
    vi.mocked(authApi.login).mockResolvedValue(session);
    const store = useAuthStore();

    await store.login({ email: 'admin@doccrm.com', password: 'password123' });

    expect(store.user).toEqual(profile);
    expect(store.isAuthenticated).toBe(true);
    expect(store.hasPermission('system:user:read')).toBe(true);
    expect(store.hasPermission('system:audit:read')).toBe(false);
    expect(store.isSystemAdmin).toBe(true);
    expect(tokenHolder.get()).toBe('access-token');
  });

  it('clears state when login fails', async () => {
    vi.mocked(authApi.login).mockRejectedValue(new Error('邮箱或密码错误'));
    const store = useAuthStore();

    await expect(
      store.login({ email: 'admin@doccrm.com', password: 'wrong-password' }),
    ).rejects.toThrow('邮箱或密码错误');

    expect(store.user).toBeNull();
    expect(store.lastError).toBe('邮箱或密码错误');
    expect(tokenHolder.get()).toBeNull();
  });

  it('restores the session and authorization profile from the refresh cookie', async () => {
    vi.mocked(authApi.refresh).mockResolvedValue(session);
    const store = useAuthStore();

    await store.initialize();

    expect(store.initialized).toBe(true);
    expect(store.user).toEqual(profile);
    expect(store.permissions).toContain('system:user:read');
    expect(tokenHolder.get()).toBe('access-token');
  });

  it('finishes initialization without a session when refresh fails', async () => {
    vi.mocked(authApi.refresh).mockRejectedValue(new Error('unauthorized'));
    const store = useAuthStore();

    await store.initialize();

    expect(store.initialized).toBe(true);
    expect(store.user).toBeNull();
    expect(tokenHolder.get()).toBeNull();
  });

  it('clears local state after logout', async () => {
    vi.mocked(authApi.login).mockResolvedValue(session);
    vi.mocked(authApi.logout).mockResolvedValue({ revokedSessions: 1 });
    const store = useAuthStore();

    await store.login({ email: 'admin@doccrm.com', password: 'password123' });
    await store.logout();

    expect(store.user).toBeNull();
    expect(store.profile).toBeNull();
    expect(tokenHolder.get()).toBeNull();
    expect(authApi.logout).toHaveBeenCalledOnce();
  });
});
