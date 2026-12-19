# DocCRM M1-A：组织与权限管理

- 阶段：M1-A
- 状态：已完成
- 依赖：M0 / M0.1（认证、Refresh Token、Redis、TypeORM Migration、统一响应与审计）
- 范围：用户、组织/部门/团队、角色、功能权限、数据范围、后端强制校验、审计、前端管理界面
- 不包含：客户、商机、合同等业务表与业务页面（M1-B 起实施）

## 1. 设计原则

1. 复用 M0 的 `sys_user`、`sys_refresh_token`、`sys_operation_log`，不重复建表。
2. 数据库变更全部通过 TypeORM Migration 管理，`synchronize` 永久关闭。
3. 授权结果只从服务端认证上下文与数据库计算，前端不得提交 userId、departmentId 或权限范围决定授权。
4. 功能权限：同一用户多个启用角色的授权取并集。
5. 数据权限：同一资源、同一操作的多角色约束执行限制性求交（AND），不得取最大范围。
6. 未配置数据范围时默认拒绝；系统管理角色不自动获得业务数据 `ALL`。
7. 权限数据按请求实时读取数据库，不在 JWT 中固化角色/权限，不设置会跨请求残留的 ACL 缓存。
8. 关键授权操作写入审计，审计元数据不包含密码、JWT、Refresh Token 或密钥。

## 2. 数据模型

### 2.1 `sys_user` 扩展

| 字段                    | 类型                          | 说明                                                                     |
| ----------------------- | ----------------------------- | ------------------------------------------------------------------------ |
| `username`              | `varchar(64)` UNIQUE NOT NULL | 用户名，Migration 为存量用户回填                                         |
| `phone`                 | `varchar(32) NULL`            | 手机号                                                                   |
| `primary_department_id` | `varchar(36) NULL`            | 主部门，FK `sys_department.id`，删除置空                                 |
| `auth_version`          | `int NOT NULL DEFAULT 0`      | 认证版本；停用/启用时递增，旧 Access Token 立即失效                      |
| `status`                | `varchar(20)`                 | `ACTIVE` / `DISABLED` / `LOCKED`，Migration 将存量 `active` 等统一为大写 |

保留字段：`email`、`password_hash`（Argon2id）、`display_name`、`last_login_at`、`created_at`、`updated_at`、`deleted_at`。

### 2.2 组织与部门 `sys_department`

| 字段                                       | 类型                                  | 说明                               |
| ------------------------------------------ | ------------------------------------- | ---------------------------------- |
| `id`                                       | `varchar(36)` PK                      | UUID                               |
| `parent_id`                                | `varchar(36) NULL`                    | 自关联父节点，`ON DELETE RESTRICT` |
| `name` / `code`                            | `varchar(100)` / `varchar(64)` UNIQUE | 名称、编码                         |
| `type`                                     | `varchar(20)`                         | `COMPANY` / `DEPARTMENT` / `TEAM`  |
| `description`                              | `varchar(500) NULL`                   | 描述                               |
| `sort_order`                               | `int`                                 | 排序                               |
| `status`                                   | `varchar(20)`                         | `ACTIVE` / `DISABLED`              |
| `leader_id`                                | `varchar(36) NULL`                    | 负责人，FK `sys_user.id`，删除置空 |
| `created_at` / `updated_at` / `deleted_at` | `datetime(6)`                         | 审计时间、软删除                   |

约束：公司为根节点；部门归属公司或上级部门；团队归属部门；调整上级时在服务层检测并阻止循环引用；存在子组织或成员时禁止删除。

### 2.3 团队成员 `sys_department_member`

`department_id + user_id` 唯一，`is_manager` 标记团队管理者。团队直接维护成员；部门成员由用户主部门与下属团队成员汇总展示。

### 2.4 角色与用户角色

`sys_role`：`code` UNIQUE、`name`、`description`、`status`、`is_system`、时间戳。系统内置角色不能停用或删除。

`sys_user_role`：复合主键 `(user_id, role_id)`、`assigned_by`、`assigned_at`。支持一个用户多角色。

### 2.5 功能权限

`sys_permission`：`code` UNIQUE、`name`、`module`、`action`、`description`、`status`。权限字典由 Seed 维护，普通管理只配置角色拥有哪些权限，不提供任意创建权限编码的 API。

`sys_role_permission`：复合主键 `(role_id, permission_id)`、`assigned_at`。

### 2.6 数据范围与显式共享

`sys_role_data_scope`：唯一键 `(role_id, resource_code, action)`，字段 `scope_type`、`include_descendants`、时间戳。

`sys_data_share`：用于 `SHARED` 数据范围的显式授权，记录 `resource_code`、`resource_id`、`action`、`grantee_type`（`USER` / `DEPARTMENT`）、`grantee_id`、`granted_by`、`expires_at`。无有效共享记录时 `SHARED` 一律拒绝。

### 2.7 审计扩展

`sys_operation_log` 新增：

- `result`：`SUCCESS` / `FAILURE`。
- `summary`：最长 500 字符的变更摘要。
- `idx_operation_log_result` 索引。

脱敏后的结构化明细继续存放在 `metadata` JSON 字段。

## 3. 默认角色与权限矩阵

通过幂等 Seed 初始化 7 个角色，重复执行不会产生重复数据。

| 角色编码           | 名称          | 功能权限               | 默认数据范围                                              |
| ------------------ | ------------- | ---------------------- | --------------------------------------------------------- |
| `SYS_ADMIN`        | 系统管理员    | 全部 14 项系统管理权限 | 无（默认拒绝业务数据）                                    |
| `SALES`            | 销售人员      | 无系统管理权限         | customer / opportunity / contract：`SELF`                 |
| `SALES_MANAGER`    | 销售经理      | 无系统管理权限         | customer / opportunity / contract：`DEPARTMENT`（含下级） |
| `PRESALES`         | 售前/方案人员 | 无系统管理权限         | customer / opportunity：`SELF`                            |
| `LEGAL`            | 法务人员      | 无系统管理权限         | contract：`SELF`                                          |
| `DELIVERY`         | 交付人员      | 无系统管理权限         | contract：`SELF`                                          |
| `CUSTOMER_SUCCESS` | 客户成功人员  | 无系统管理权限         | customer：`SELF`                                          |

功能权限字典（14 项）：

```text
system:user:read/ create/ update/ disable
system:department:read/ create/ update/ disable
system:role:read/ create/ update/ assign
system:permission:read
system:audit:read
```

系统管理员只拥有系统治理权限，不自动获得业务数据 `ALL`；业务数据权限必须显式授予角色。

## 4. 数据范围计算规则

### 4.1 范围类型

- `SELF`：目标数据负责人就是当前用户。
- `TEAM`：目标负责人或目标归属团队与当前用户所属/负责团队存在交集。
- `DEPARTMENT`：目标部门在当前用户主部门、成员团队、负责部门及其允许的下级范围内；`include_descendants=false` 时只允许直接所属范围。
- `SHARED`：目标 `resource_id` 存在且未过期的显式共享记录，且共享对象为用户本人或其所属部门。
- `ALL`：当前部署范围全部数据。必须显式配置。

### 4.2 多角色求交

对同一 `resource_code + action`，收集用户所有启用角色的数据范围策略，并逐条执行 AND：

```text
effective_access = policy_1(target) AND policy_2(target) AND ... AND policy_n(target)
```

- `SALES + SALES_MANAGER` 同时拥有 `SELF` 与 `DEPARTMENT`，结果只能访问本人负责的数据，不能扩大为部门范围。
- 没有配置任何策略时返回拒绝。
- 展示用“最窄范围”取秩：`SELF < TEAM < SHARED < DEPARTMENT < ALL`；实际判定不依赖秩，而依赖逐策略求交。
- `include_descendants` 在展示层取所有 DEPARTMENT 策略的逻辑与。

### 4.3 组织变化与共享

- 主部门调整、团队成员变化、部门负责人变化在每次请求时实时读取数据库，无跨请求缓存。
- 停用部门不参与有效范围子树。
- `SHARED` 共享记录按 `expires_at` 判断有效性；过期即拒绝。

### 4.4 统一服务

- `PermissionService`：功能权限、角色摘要、当前用户完整授权档案。
- `DataScopeService`：`getEffectiveScopes`、`getEffectiveScope`、`canAccess`、`assertCanAccess`，供后续客户/商机/合同模块统一调用。
- `PermissionGuard`：`@RequirePermissions(...)` 元数据强制校验，默认拒绝。
- `CurrentUser`：从服务端认证上下文获取用户，不接受前端提交的 userId 作为授权依据。

## 5. 权限缓存与会话失效策略

1. JWT 只包含 `sub`、`email`、`name`、`ver`、`jti`、`type` 等身份信息，不包含角色或权限列表。
2. `PermissionGuard` 每次请求从数据库读取启用角色的功能权限，因此角色/权限修改立即生效。
3. 数据范围每次校验实时读取用户主部门、团队成员、负责部门与角色数据范围。
4. 用户停用/启用时 `auth_version` 递增；`JwtAuthGuard` 比对 Token `ver` 与数据库 `auth_version`，不一致立即 401。
5. 用户停用时同时撤销该用户全部未撤销 Refresh Token；旧 Refresh Cookie 无法继续换取令牌。
6. 不使用会保留旧权限的 Redis ACL 缓存；Redis 仅用于 Access Token 拒绝列表与登录限流。
7. 多实例部署时，数据库为唯一授权事实源，无需广播缓存失效。

## 6. API 清单

统一前缀 `/api/v1`，全部管理接口要求认证与对应功能权限。

### 用户

| 方法  | 路径                       | 权限                  |
| ----- | -------------------------- | --------------------- |
| GET   | `/admin/users`             | `system:user:read`    |
| POST  | `/admin/users`             | `system:user:create`  |
| GET   | `/admin/users/:id`         | `system:user:read`    |
| PATCH | `/admin/users/:id`         | `system:user:update`  |
| POST  | `/admin/users/:id/disable` | `system:user:disable` |
| POST  | `/admin/users/:id/enable`  | `system:user:disable` |
| POST  | `/admin/users/:id/roles`   | `system:role:assign`  |

### 组织与团队

| 方法   | 路径                                     | 权限                        |
| ------ | ---------------------------------------- | --------------------------- |
| GET    | `/admin/departments?format=tree\|flat`   | `system:department:read`    |
| POST   | `/admin/departments`                     | `system:department:create`  |
| GET    | `/admin/departments/:id`                 | `system:department:read`    |
| PATCH  | `/admin/departments/:id`                 | `system:department:update`  |
| POST   | `/admin/departments/:id/disable`         | `system:department:disable` |
| POST   | `/admin/departments/:id/enable`          | `system:department:disable` |
| DELETE | `/admin/departments/:id`                 | `system:department:disable` |
| GET    | `/admin/departments/:id/members`         | `system:department:read`    |
| POST   | `/admin/departments/:id/members`         | `system:department:update`  |
| DELETE | `/admin/departments/:id/members/:userId` | `system:department:update`  |

### 角色与权限

| 方法  | 路径                           | 权限                     |
| ----- | ------------------------------ | ------------------------ |
| GET   | `/admin/roles`                 | `system:role:read`       |
| POST  | `/admin/roles`                 | `system:role:create`     |
| GET   | `/admin/roles/:id`             | `system:role:read`       |
| PATCH | `/admin/roles/:id`             | `system:role:update`     |
| GET   | `/admin/roles/:id/permissions` | `system:role:read`       |
| PUT   | `/admin/roles/:id/permissions` | `system:role:update`     |
| GET   | `/admin/roles/:id/data-scopes` | `system:role:read`       |
| PUT   | `/admin/roles/:id/data-scopes` | `system:role:update`     |
| GET   | `/admin/roles/:id/members`     | `system:role:read`       |
| GET   | `/admin/permissions`           | `system:permission:read` |

### 审计与当前用户

| 方法 | 路径                | 权限                |
| ---- | ------------------- | ------------------- |
| GET  | `/admin/audit-logs` | `system:audit:read` |
| GET  | `/auth/me`          | 已认证用户          |

`GET /auth/me` 返回用户基本信息、主部门、所属团队、角色、功能权限、有效数据范围和用户状态。授权结果完全由服务端计算。

## 7. 审计事件

至少记录：

```text
system.user.created / updated / disabled / enabled
system.user.roles.assigned
system.department.created / updated / disabled / enabled / deleted
system.department.members.added / removed
system.role.created / updated
system.role.permissions.updated
system.role.data_scopes.updated
authz.denied（权限拒绝，result=FAILURE）
```

每条记录包含操作者、操作类型、资源、时间、traceId、结果、摘要与脱敏 metadata。审计查询只允许 `system:audit:read` 用户访问。

## 8. 前端页面

在现有 Vue 3 + TDesign Vue Next 布局中新增“系统管理”入口：

| 路由                 | 页面     | 能力                                                     |
| -------------------- | -------- | -------------------------------------------------------- |
| `/admin/users`       | 用户管理 | 搜索、分页、新建、编辑、主部门、角色、启用/停用          |
| `/admin/departments` | 组织架构 | 树形展示、公司/部门/团队、调整上级、成员、启停、删除保护 |
| `/admin/roles`       | 角色管理 | 角色列表、新建/编辑、启停、进入详情                      |
| `/admin/roles/:id`   | 角色详情 | 功能权限分组配置、数据范围、成员、授权变更记录           |
| `/admin/audit-logs`  | 操作审计 | 筛选、分页、详情与脱敏 metadata                          |

页面调用真实 API，不使用 Mock；错误提示由统一响应层转换为业务消息，不展示 SQL、Axios 或后端堆栈；弹窗使用 TDesign Dialog，不使用浏览器原生 alert/confirm。

## 9. 测试

- 独立测试库：`doccrm_test`，测试前清理并执行全部 Migration。
- 真实基础设施：MySQL 8.4.13、Redis 7.4.12、FalkorDB 4.22.3、Bull。
- 集成测试覆盖：401/403、用户 CRUD、重复用户名/邮箱、停用即时失效、启用、多角色、部门树/循环/删除保护/团队成员、角色 CRUD/权限替换/系统角色保护、数据范围求交/默认拒绝/共享/过期共享/部门移动、审计脱敏与权限、功能权限即时生效、系统管理员不绕过业务数据授权。
- 命令：

```powershell
pnpm test
pnpm test:integration
pnpm verify:migrations
pnpm typecheck
pnpm lint
pnpm build
```

实际结果见 [M1-A 测试报告](./testing/m1-a-test-report.md)。

## 10. 已知限制与 M1-B 前置条件

1. 尚未实现客户、联系人、商机、合同、回款等业务资源；`DataScopeService` 已提供统一入口，待业务模块接入。
2. 尚未提供数据共享管理 API/UI；`sys_data_share` 表与 `SHARED` 校验已就绪，业务阶段补充授权入口。
3. 密码重置、MFA、登录设备管理不在 M1-A 范围。
4. 角色不支持删除；系统角色不可停用，普通角色可停用。后续如需删除必须增加引用检查与审计。
5. 数据范围配置中的 `resource_code` 由业务模块约定，M1-A 不限制业务资源枚举。
6. M1-B 必须先定义业务资源标识、负责人字段与共享授权入口，再调用 `DataScopeService`，不得在 Controller 内重复实现范围算法。
