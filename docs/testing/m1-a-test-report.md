# DocCRM M1-A 测试报告

- 报告日期：2026-11-13
- 阶段：M1-A 组织与权限管理
- 环境：Windows 10 + WSL2 Ubuntu 26.04
- 基础设施：MySQL 8.4.13（Windows 服务）、Redis 7.4.12（WSL2 Docker）、FalkorDB 4.22.3（WSL2 Docker）
- 测试数据库：`doccrm_test`（与 `doccrm_dev` 隔离，测试前清理并执行全部 Migration）
- Migration 验证库：`doccrm_migration_test`
- 结论：**通过**

## 1. 质量门禁

| 检查                         | 命令                     | 实际结果                                  |
| ---------------------------- | ------------------------ | ----------------------------------------- |
| ESLint（0 warning）          | `pnpm lint`              | PASS                                      |
| TypeScript（shared/api/web） | `pnpm typecheck`         | PASS                                      |
| 格式检查                     | `pnpm format:check`      | PASS                                      |
| 单元测试                     | `pnpm test`              | PASS                                      |
| 集成测试                     | `pnpm test:integration`  | PASS                                      |
| Migration up/down/up         | `pnpm verify:migrations` | PASS                                      |
| 生产构建                     | `pnpm build`             | PASS（Vite 主 chunk 体积告警，见第 7 节） |

## 2. 单元测试

API（Jest）：

```text
Test Suites: 5 passed, 5 total
Tests:       20 passed, 20 total
```

Web（Vitest）：

```text
Test Files: 3 passed (3)
Tests:      11 passed (11)
```

Web 覆盖新增：

- 登录后加载完整授权档案，`hasPermission()` 正确判断。
- Refresh 恢复会话时重新获取角色/权限。
- 管理路由声明 `system:user:read`、`system:audit:read` 权限元数据。
- 登录失败清理本地状态。

## 3. 集成测试

命令：

```powershell
pnpm test:integration
```

实际结果：

```text
PASS test/m1-rbac.e2e-spec.ts
PASS test/auth.e2e-spec.ts
PASS test/infrastructure.e2e-spec.ts

Test Suites: 3 passed, 3 total
Tests:       33 passed, 33 total
```

### 3.1 M1-A 用例矩阵（14 项）

| 类别       | 用例                                                                                                                                                                          | 结果 |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| Seed       | 7 个角色、14 项权限、管理员 SYS_ADMIN 关联                                                                                                                                    | PASS |
| 认证       | 未登录管理 API 返回 401/40100                                                                                                                                                 | PASS |
| 权限       | 已登录无权限返回 403/40300，并写 `authz.denied` 失败审计                                                                                                                      | PASS |
| 权限隔离   | 仅有 `system:user:create` 的用户不能通过创建请求夹带 `roleIds`，也不能调用角色分配接口                                                                                        | PASS |
| 当前用户   | `/auth/me` 返回角色、权限、数据范围，且不暴露密码                                                                                                                             | PASS |
| 用户       | 创建、编辑、主部门、多角色、重复用户名/邮箱 409                                                                                                                               | PASS |
| 会话       | 停用后旧 Access Token 401、Refresh Cookie 失效；启用后必须重新登录                                                                                                            | PASS |
| 管理员保护 | 禁止自我停用、禁止移除最后一个启用系统管理员的角色                                                                                                                            | PASS |
| 组织       | 公司/部门/团队树、类型约束、循环引用阻止、有子组织/成员时禁止删除、团队成员增删、启停                                                                                         | PASS |
| 角色       | 创建、重复编码 409、功能权限替换、数据范围替换、系统角色禁止停用                                                                                                              | PASS |
| 即时性     | 角色功能权限移除后，旧 Token 下一请求立即 403                                                                                                                                 | PASS |
| 数据范围   | 多角色 `SELF + DEPARTMENT` 求交后仍为本人；`DEPARTMENT` 含下级；越权部门拒绝；系统管理员无业务数据范围时拒绝；未配置默认拒绝；`SHARED` 无共享拒绝、有效共享通过、过期共享拒绝 | PASS |
| 部门移动   | 修改主部门后数据范围立即重算，旧部门拒绝、新部门通过                                                                                                                          | PASS |
| 审计       | 未授权查询 403；管理员可按操作前缀/结果筛选；密码与哈希不出现在审计响应                                                                                                       | PASS |

### 3.2 M0 回归（12 项）

登录、Argon2id、Refresh Cookie 属性、跨站刷新拒绝、CORS 预检、Access Token 拒绝列表、登录限流、Refresh 轮换与重放撤销、登出、traceId、401/400 统一错误均通过。

### 3.3 基础设施（7 项）

MySQL `SELECT 1`、Redis PING、FalkorDB `GRAPH.QUERY RETURN 1`、Bull 队列诊断、健康检查、事务回滚均通过。

## 4. Migration 验证

命令：

```powershell
pnpm verify:migrations
```

实际结果：

```text
PASS Migration up：系统表与 M1-A 组织权限表已创建
PASS Migration down #1：仅回滚 M1-A，M0 系统表保留
PASS Migration down #2：M0 系统表已回滚
PASS Migration up：migrations 记录数=2
Migration 全流程验证通过（up -> down M1-A -> down M0 -> up）。
```

## 5. Seed 幂等验证

连续执行两次 `pnpm db:seed`：

```text
第一次：权限新增 14 | 角色新增 7 | 角色权限关联新增 14 | 数据范围新增 11 | 管理员关联成功
第二次：权限新增 0 | 角色新增 0 | 角色权限关联新增 0 | 数据范围新增 0 | 管理员关联成功
```

未生成重复角色、权限、用户或角色关联。

## 6. 前端真实接口验证

使用 Chromium 访问真实 API（`http://127.0.0.1:5173`）：

| 页面                 | 验证内容                                         | 结果 |
| -------------------- | ------------------------------------------------ | ---- |
| `/admin/users`       | 用户列表、筛选、分页、新建/编辑/角色/启停入口    | PASS |
| `/admin/departments` | 空状态、新建公司、添加下级、类型与上级联动       | PASS |
| `/admin/roles`       | 7 个默认角色、内置标识、详情入口                 | PASS |
| `/admin/roles/:id`   | 功能权限分组、数据范围、成员、授权变更记录标签页 | PASS |
| `/admin/audit-logs`  | 审计列表、筛选、分页、详情                       | PASS |
| 1280px / 1440px      | 布局无页面级横向截断，表格在容器内展示           | PASS |

前端未使用 Mock 数据，所有页面调用真实 `/api/v1/admin/*` 接口。

## 7. 已知问题与残余风险

1. Vite 生产构建提示主 chunk 约 1.64 MB（gzip 437 KB），属于现有依赖体积告警，不影响功能；后续可做 TDesign 按需拆分。
2. M1-A 未提供数据共享管理 API/UI，`sys_data_share` 与 `SHARED` 校验已实现，待业务模块（客户/商机/合同）提供共享授权入口。
3. 角色删除未开放；系统内置角色通过状态保护，普通角色仅支持停用。
4. 数据范围 `resource_code` 由后续业务模块约定，M1-A 不维护业务资源字典。
5. 密码重置、MFA、登录设备管理不在本阶段范围。
6. 权限与数据范围按请求实时读取，未启用 Redis ACL 缓存；如后续引入缓存，必须按 `auth_version` 与授权变更事件失效。

## 8. 结论

M1-A 的用户、组织、角色、功能权限、数据范围、后端强制校验、会话即时失效、审计和前端管理页面均通过真实 MySQL/Redis/FalkorDB 集成测试，M0 登录与令牌链路回归通过。可以进入 M1-B，但需先完成 M1-B 的业务资源与共享授权模型设计。
