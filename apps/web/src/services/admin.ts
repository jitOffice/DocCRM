import type {
  AddDepartmentMembersRequest,
  ApproveRegistrationRequest,
  AssignUserRolesRequest,
  AuditLogItem,
  AuditLogQuery,
  CreateDepartmentRequest,
  CreateRoleRequest,
  CreateUserRequest,
  DepartmentDetail,
  DepartmentNode,
  DepartmentSummary,
  PaginatedData,
  PermissionItem,
  RegistrationHistoryItem,
  RejectRegistrationRequest,
  RoleDataScopeItem,
  RoleDetail,
  RoleListItem,
  RoleListQuery,
  RolePermissionsData,
  SetRoleDataScopesRequest,
  SetRolePermissionsRequest,
  UpdateDepartmentRequest,
  UpdateRoleRequest,
  UpdateUserRequest,
  UserDetail,
  UserListQuery,
  UserSummary,
} from '@doccrm/shared';
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from './http';

export const adminInvitationsApi = {
  create(payload: { departmentId: string; roleIds: string[]; expiresInHours: number }): Promise<{ id: string; token: string; expiresAt: string }> {
    return apiPost('/admin/registration-invitations', payload);
  },
  list(): Promise<Array<{ id: string; departmentId: string; expiresAt: string; status: string }>> { return apiGet('/admin/registration-invitations'); },
  revoke(id: string): Promise<{ revoked: true }> { return apiDelete('/admin/registration-invitations/' + id); },
};
export const adminUsersApi = {
  remove(id: string): Promise<{ id: string; deleted: true }> { return apiDelete('/admin/users/' + id); },
  list(params: Partial<UserListQuery>): Promise<PaginatedData<UserSummary>> {
    return apiGet<PaginatedData<UserSummary>>('/admin/users', { params });
  },
  get(id: string): Promise<UserDetail> {
    return apiGet<UserDetail>(`/admin/users/${id}`);
  },
  create(payload: CreateUserRequest): Promise<UserDetail> {
    return apiPost<UserDetail>('/admin/users', payload);
  },
  update(id: string, payload: UpdateUserRequest): Promise<UserDetail> {
    return apiPatch<UserDetail>(`/admin/users/${id}`, payload);
  },
  disable(id: string): Promise<UserDetail> {
    return apiPost<UserDetail>(`/admin/users/${id}/disable`);
  },
  resetPassword(id: string, payload: { newPassword: string }): Promise<{ success: true }> {
    return apiPost<{ success: true }>(`/admin/users/${id}/reset-password`, payload, {
      silent: true,
    });
  },
  enable(id: string): Promise<UserDetail> {
    return apiPost<UserDetail>(`/admin/users/${id}/enable`);
  },
  approveRegistration(id: string, payload: ApproveRegistrationRequest): Promise<UserDetail> {
    return apiPost<UserDetail>(`/admin/users/${id}/approve-registration`, payload);
  },
  rejectRegistration(id: string, payload: RejectRegistrationRequest = {}): Promise<UserDetail> {
    return apiPost<UserDetail>(`/admin/users/${id}/reject-registration`, payload);
  },
  registrationHistory(id: string): Promise<RegistrationHistoryItem[]> {
    return apiGet<RegistrationHistoryItem[]>(`/admin/users/${id}/registration-history`, {
      silent: true,
    });
  },
  setRoles(id: string, payload: AssignUserRolesRequest): Promise<UserDetail> {
    return apiPost<UserDetail>(`/admin/users/${id}/roles`, payload);
  },
};

export const adminDepartmentsApi = {
  tree(params?: { q?: string; status?: string }): Promise<DepartmentNode[]> {
    return apiGet<DepartmentNode[]>('/admin/departments', {
      params: { ...params, format: 'tree' },
    });
  },
  flat(params?: { q?: string; status?: string }): Promise<DepartmentSummary[]> {
    return apiGet<DepartmentSummary[]>('/admin/departments', {
      params: { ...params, format: 'flat' },
    });
  },
  get(id: string): Promise<DepartmentDetail> {
    return apiGet<DepartmentDetail>(`/admin/departments/${id}`);
  },
  create(payload: CreateDepartmentRequest): Promise<DepartmentDetail> {
    return apiPost<DepartmentDetail>('/admin/departments', payload);
  },
  update(id: string, payload: UpdateDepartmentRequest): Promise<DepartmentDetail> {
    return apiPatch<DepartmentDetail>(`/admin/departments/${id}`, payload);
  },
  disable(id: string): Promise<DepartmentDetail> {
    return apiPost<DepartmentDetail>(`/admin/departments/${id}/disable`);
  },
  enable(id: string): Promise<DepartmentDetail> {
    return apiPost<DepartmentDetail>(`/admin/departments/${id}/enable`);
  },
  remove(id: string): Promise<{ id: string; deleted: true }> {
    return apiDelete<{ id: string; deleted: true }>(`/admin/departments/${id}`);
  },
  members(id: string): Promise<UserSummary[]> {
    return apiGet<UserSummary[]>(`/admin/departments/${id}/members`);
  },
  addMembers(id: string, payload: AddDepartmentMembersRequest): Promise<UserSummary[]> {
    return apiPost<UserSummary[]>(`/admin/departments/${id}/members`, payload);
  },
  removeMember(id: string, userId: string): Promise<UserSummary[]> {
    return apiDelete<UserSummary[]>(`/admin/departments/${id}/members/${userId}`);
  },
};

export const adminRolesApi = {
  list(params: Partial<RoleListQuery>): Promise<PaginatedData<RoleListItem>> {
    return apiGet<PaginatedData<RoleListItem>>('/admin/roles', { params });
  },
  get(id: string): Promise<RoleDetail> {
    return apiGet<RoleDetail>(`/admin/roles/${id}`);
  },
  create(payload: CreateRoleRequest): Promise<RoleDetail> {
    return apiPost<RoleDetail>('/admin/roles', payload);
  },
  update(id: string, payload: UpdateRoleRequest): Promise<RoleDetail> {
    return apiPatch<RoleDetail>(`/admin/roles/${id}`, payload);
  },
  getPermissions(id: string): Promise<RolePermissionsData> {
    return apiGet<RolePermissionsData>(`/admin/roles/${id}/permissions`);
  },
  setPermissions(id: string, payload: SetRolePermissionsRequest): Promise<RolePermissionsData> {
    return apiPut<RolePermissionsData>(`/admin/roles/${id}/permissions`, payload);
  },
  getDataScopes(id: string): Promise<RoleDataScopeItem[]> {
    return apiGet<RoleDataScopeItem[]>(`/admin/roles/${id}/data-scopes`);
  },
  setDataScopes(id: string, payload: SetRoleDataScopesRequest): Promise<RoleDataScopeItem[]> {
    return apiPut<RoleDataScopeItem[]>(`/admin/roles/${id}/data-scopes`, payload);
  },
  members(id: string): Promise<UserSummary[]> {
    return apiGet<UserSummary[]>(`/admin/roles/${id}/members`);
  },
};

export const adminPermissionsApi = {
  list(): Promise<PermissionItem[]> {
    return apiGet<PermissionItem[]>('/admin/permissions');
  },
};

export const adminAuditApi = {
  list(params: Partial<AuditLogQuery>): Promise<PaginatedData<AuditLogItem>> {
    return apiGet<PaginatedData<AuditLogItem>>('/admin/audit-logs', { params });
  },
};
