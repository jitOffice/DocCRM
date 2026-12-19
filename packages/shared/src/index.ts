export const API_PREFIX = 'api/v1';
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export const ApiErrorCode = {
  OK: 0,
  VALIDATION_FAILED: 40000,
  UNAUTHORIZED: 40100,
  FORBIDDEN: 40300,
  NOT_FOUND: 40400,
  CONFLICT: 40900,
  UNPROCESSABLE: 42200,
  RATE_LIMITED: 42900,
  INTERNAL_ERROR: 50000,
  SERVICE_UNAVAILABLE: 50300,
} as const;

export type ApiErrorCode = (typeof ApiErrorCode)[keyof typeof ApiErrorCode];

export interface ApiResponse<T = unknown> {
  code: ApiErrorCode | number;
  message: string;
  data: T;
  traceId: string;
}

export interface ApiErrorResponse {
  code: ApiErrorCode | number;
  message: string;
  data: null;
  traceId: string;
}

export type UserStatus = 'PENDING' | 'ACTIVE' | 'REJECTED' | 'DISABLED' | 'LOCKED';
export type EntityStatus = 'ACTIVE' | 'DISABLED';
export type DepartmentType = 'COMPANY' | 'DEPARTMENT' | 'TEAM';
export type DataScopeType = 'SELF' | 'TEAM' | 'DEPARTMENT' | 'SHARED' | 'ALL';
export type AuditResult = 'SUCCESS' | 'FAILURE';

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  displayName: string;
  phone: string | null;
  status: UserStatus;
  primaryDepartmentId: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface DepartmentSummary {
  id: string;
  name: string;
  code: string;
  type: DepartmentType;
  parentId: string | null;
  status: EntityStatus;
}

export interface RoleSummary {
  id: string;
  code: string;
  name: string;
  isSystem: boolean;
}

export interface EffectiveDataScope {
  resourceCode: string;
  action: string;
  scopeType: DataScopeType;
  includeDescendants: boolean;
}

export interface CurrentUserProfile extends AuthUser {
  primaryDepartment: DepartmentSummary | null;
  teams: DepartmentSummary[];
  roles: RoleSummary[];
  permissions: string[];
  dataScopes: EffectiveDataScope[];
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface SendEmailVerificationRequest {
  email: string;
}

export interface PasswordResetRequestResponse {
  message: string;
  expiresInSeconds: number;
  resendAfterSeconds: number;
}
export interface PasswordResetVerifyResponse { resetToken: string; expiresInSeconds: number; }
export interface PasswordResetConfirmResponse { success: true; message: string; }

export interface SendEmailVerificationResponse {
  sent: true;
  expiresInSeconds: number;
  resendAfterSeconds: number;
}

export interface RegisterRequest {
  email: string;
  password: string;
  verificationCode: string;
  invitationCode: string;
  fingerprint: string;
}

export type RegistrationAccountState =
  | 'NEW'
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'UNAVAILABLE';

export interface RegistrationPrecheckRequest {
  email: string;
  verificationCode: string;
  invitationCode: string;
}

export interface RegistrationPrecheckResponse {
  state: RegistrationAccountState;
  canSubmit: boolean;
  message: string;
}

export interface RegisterResponseData {
  registered: true;
  pendingApproval: true;
  resubmitted?: boolean;
}

export interface AuthTokenData {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: AuthUser;
}

export type LoginResponseData = AuthTokenData;

export type RefreshResponseData = AuthTokenData;

export interface LogoutResponseData {
  revokedSessions: number;
}

export type DependencyStatus = 'up' | 'down';

export interface DependencyCheck {
  status: DependencyStatus;
  latencyMs: number | null;
  reason?: string;
}

export interface HealthReport {
  status: 'ok' | 'degraded';
  service: string;
  version: string;
  timestamp: string;
  uptimeSeconds: number;
  dependencies?: Record<string, DependencyCheck>;
}

export interface LivenessReport {
  status: 'ok';
  service: string;
  version: string;
  timestamp: string;
  uptimeSeconds: number;
}

export interface PaginationQuery {
  page: number;
  pageSize: number;
}

export interface PaginatedData<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface PermissionItem {
  id: string;
  code: string;
  name: string;
  module: string;
  action: string;
  description: string | null;
  status: EntityStatus;
}

export interface UserSummary extends AuthUser {
  primaryDepartment: DepartmentSummary | null;
  teams: DepartmentSummary[];
  roles: RoleSummary[];
  registrationSubmittedAt: string | null;
  registrationAttempt: number;
}

export interface UserDetail extends UserSummary {
  updatedAt: string;
}

export interface UserListQuery extends PaginationQuery {
  includeDescendants?: boolean;
  q?: string;
  status?: UserStatus;
  departmentId?: string;
  roleId?: string;
}

export interface CreateUserRequest {
  roleIds?: string[];
  status?: 'ACTIVE' | 'DISABLED';
  username: string;
  email: string;
  displayName: string;
  password: string;
  phone?: string | null;
  primaryDepartmentId?: string | null;
}

export interface UpdateUserRequest {
  username?: string;
  email?: string;
  displayName?: string;
  phone?: string | null;
  primaryDepartmentId?: string | null;
}

export interface AssignUserRolesRequest {
  roleIds: string[];
}

export interface RejectRegistrationRequest {
  reason?: string;
}

export type RegistrationHistoryAction = 'SUBMITTED' | 'RESUBMITTED' | 'APPROVED' | 'REJECTED';

export interface RegistrationHistoryReviewer {
  id: string;
  displayName: string;
  email: string;
}

export interface RegistrationHistoryItem {
  id: string;
  action: RegistrationHistoryAction;
  attempt: number | null;
  result: AuditResult;
  reason: string | null;
  summary: string | null;
  reviewer: RegistrationHistoryReviewer | null;
  createdAt: string;
}

export interface DepartmentNode {
  id: string;
  parentId: string | null;
  name: string;
  code: string;
  type: DepartmentType;
  description: string | null;
  sortOrder: number;
  status: EntityStatus;
  leaderId: string | null;
  leaderName: string | null;
  memberCount: number;
  children: DepartmentNode[];
}

export interface DepartmentDetail extends Omit<DepartmentNode, 'children'> {
  children: DepartmentNode[];
  members: UserSummary[];
}

export interface CreateDepartmentRequest {
  parentId?: string | null;
  name: string;
  code: string;
  type: DepartmentType;
  description?: string | null;
  sortOrder?: number;
  leaderId?: string | null;
}

export interface UpdateDepartmentRequest {
  parentId?: string | null;
  name?: string;
  code?: string;
  description?: string | null;
  sortOrder?: number;
  leaderId?: string | null;
}

export interface AddDepartmentMembersRequest {
  userIds: string[];
}

export interface RoleListItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: EntityStatus;
  isSystem: boolean;
  memberCount: number;
  permissionCount: number;
  dataScopeCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface RoleDetail extends RoleListItem {
  permissions: PermissionItem[];
  dataScopes: RoleDataScopeItem[];
}

export interface RoleListQuery extends PaginationQuery {
  q?: string;
  status?: EntityStatus;
}

export interface CreateRoleRequest {
  code: string;
  name: string;
  description?: string | null;
}

export interface UpdateRoleRequest {
  name?: string;
  description?: string | null;
  status?: EntityStatus;
}

export interface RolePermissionsData {
  roleId: string;
  permissionCodes: string[];
  permissions: PermissionItem[];
}

export interface SetRolePermissionsRequest {
  permissionCodes: string[];
}

export interface RoleDataScopeItem {
  id: string;
  roleId: string;
  resourceCode: string;
  action: string;
  scopeType: DataScopeType;
  includeDescendants: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DataScopeRuleInput {
  resourceCode: string;
  action: string;
  scopeType: DataScopeType;
  includeDescendants?: boolean;
}

export interface SetRoleDataScopesRequest {
  scopes: DataScopeRuleInput[];
}

export interface AuditActor {
  id: string;
  displayName: string;
  email: string;
}

export interface AuditLogItem {
  id: string;
  action: string;
  result: AuditResult;
  summary: string | null;
  actor: AuditActor | null;
  resourceType: string | null;
  resourceId: string | null;
  ip: string | null;
  traceId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface AuditLogQuery extends PaginationQuery {
  action?: string;
  result?: AuditResult;
  userId?: string;
  resourceType?: string;
  resourceId?: string;
  keyword?: string;
  from?: string;
  to?: string;
}

export * from './crm';

export * from './finance';

export interface ApproveRegistrationRequest {
  primaryDepartmentId: string;
  roleIds: string[];
}
