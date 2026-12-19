# DocCRM M0 / M0.1 测试报告

> M1-A 的测试结果见 [M1-A 测试报告](./m1-a-test-report.md)。M0 报告保留为历史基线。

- 报告日期：2026-11-13
- 执行环境：Windows 10 + WSL2 Ubuntu 26.04
- 执行方式：本机真实 MySQL 8.4.13 + WSL2 Docker Redis 7.4.12 + FalkorDB 4.22.3
- 结论：**通过**（M0 基线 + M0.1 安全收口；存在已记录的 Vite 版本级告警与构建体积优化项）`n- M0.1 更新：新增 Refresh Origin 校验、CORS 白名单校验、Vite `/__open-in-editor`阻断、安全响应头与`no-store`；新增 2 项 API 单元测试与 2 项集成测试。

## 1. 环境版本

| 组件                    | 版本                             |
| ----------------------- | -------------------------------- |
| Node.js                 | 24.22.1                          |
| pnpm                    | 9.15.9                           |
| Git                     | 2.56.0                           |
| MySQL                   | 8.4.13（Windows 服务 `MySQL84`） |
| WSL2 / Ubuntu           | Ubuntu 26.04                     |
| Docker Engine / Compose | 29.9.3 / v5.7.1                  |
| Redis                   | 7.4.12                           |
| FalkorDB                | 4.22.3                           |
| NestJS                  | 10.4.22                          |
| TypeORM                 | 0.3.31                           |
| Vue / Vite              | 3.5.45 / 5.4.21                  |
| TDesign Vue Next        | 1.20.11                          |
| Vitest                  | 3.2.7                            |

## 2. 自动化测试结果

### 2.1 质量门禁

| 检查                         | 命令                             | 结果           |
| ---------------------------- | -------------------------------- | -------------- |
| 冻结安装                     | `pnpm install --frozen-lockfile` | PASS           |
| 格式化                       | `pnpm format:check`              | PASS           |
| ESLint（0 warning）          | `pnpm lint`                      | PASS           |
| TypeScript（shared/api/web） | `pnpm typecheck`                 | PASS           |
| 单元测试                     | `pnpm test`                      | PASS           |
| 生产构建                     | `pnpm build`                     | PASS           |
| 依赖安全扫描                 | `pnpm security:audit`            | PASS（阈值内） |

### 2.2 单元测试

API（Jest）：

```text
Test Suites: 5 passed, 5 total
Tests:       20 passed, 20 total
```

覆盖：

- 环境变量校验（缺失密码、短密钥、生产占位密钥、生产 Cookie 安全、CORS 通配符/格式、SameSite=None + Secure）。
- 登录 DTO 校验与邮箱归一化。
- 统一响应包裹。
- 全局异常过滤（401、400、403、500、404、非法 JSON）。
- Argon2id 哈希与校验、dummy 校验。

Web（Vitest）：

```text
Test Files: 3 passed (3)
Tests:      10 passed (10)
```

覆盖：

- 路由加载、工作区路由、404 fallback。
- 登录页 TDesign 表单渲染。
- 登录/登出/初始化/失败状态管理。
- 前端不包含 Mock 登录凭据。

### 2.3 集成测试（真实基础设施）

命令：

```powershell
pnpm test:integration
```

结果：

```text
PASS test/infrastructure.e2e-spec.ts
PASS test/auth.e2e-spec.ts
Test Suites: 2 passed, 2 total
Tests:       19 passed, 19 total
```

覆盖矩阵：

| 类别     | 用例                                         | 结果 |
| -------- | -------------------------------------------- | ---- |
| 健康检查 | `/health/live`                               | PASS |
| 健康检查 | `/health/ready`（MySQL + Redis）             | PASS |
| 健康检查 | `/health/dependencies`（FalkorDB + Bull）    | PASS |
| Redis    | PING / PONG                                  | PASS |
| FalkorDB | `GRAPH.QUERY RETURN 1`                       | PASS |
| MySQL    | `SELECT 1`                                   | PASS |
| 事务     | 插入后抛错回滚                               | PASS |
| 认证     | 登录成功，Argon2id 校验、Cookie 属性         | PASS |
| 认证     | 登录失败不区分用户是否存在                   | PASS |
| 认证     | 登录失败限流（第 6 次 429/42900）            | PASS |
| 认证     | 刷新令牌轮换                                 | PASS |
| 认证     | 旧 Refresh Token 重放撤销整个 family         | PASS |
| 认证     | 登出撤销 Refresh Token                       | PASS |
| 认证     | 登出后 Access Token 被 Redis 拒绝列表拦截    | PASS |
| 认证     | 登出后刷新失败                               | PASS |
| 认证     | 当前用户查询                                 | PASS |
| 认证     | 缺失/非法令牌统一 401/40100                  | PASS |
| 认证     | 恶意 Origin / 跨站 Sec-Fetch-Site 刷新被拒绝 | PASS |
| 认证     | CORS 预检不回显恶意 Origin                   | PASS |
| 校验     | 非法 DTO、未知字段 400/40000                 | PASS |
| 追踪     | 传入/生成 traceId                            | PASS |

### 2.4 Migration 验证

命令：

```powershell
pnpm verify:migrations
```

实际结果：

```text
PASS Migration up #1：系统表已创建
PASS Migration down：系统表已回滚
PASS Migration up #2：migrations 记录数=1
Migration 全流程验证通过（up -> down -> up）。
```

验证库：`doccrm_migration_test`（与开发库隔离）。

### 2.5 基础设施验证

命令：

```powershell
pnpm infra:verify
```

实际结果：

```text
PASS 容器健康检查
PASS Redis 未认证访问被拒绝
PASS FalkorDB 未认证访问被拒绝
PASS Redis PING -> PONG
PASS FalkorDB PING -> PONG
PASS FalkorDB 基本 Cypher 查询
PASS Redis 重启后数据持久化
PASS FalkorDB 重启后数据持久化
PASS 验证数据已清理，命名卷保留
PASS 127.0.0.1:6379（Windows -> WSL2）
PASS 127.0.0.1:6380（Windows -> WSL2）
```

验证脚本只重启容器，不删除命名卷。

## 3. 运行时验证

### 3.1 API 健康与文档

| 检查                       | 结果                                                                  |
| -------------------------- | --------------------------------------------------------------------- |
| `GET /health/ready`        | `status=ok`，MySQL/Redis `up`                                         |
| `GET /health/dependencies` | `status=ok`，FalkorDB/Queue `up`                                      |
| `GET /api/docs`            | HTTP 200，Swagger UI 正常                                             |
| `GET /api-json`            | OpenAPI 3.0.0，包含认证、错误、分页 schema                            |
| 未知 API 路由              | HTTP 404，`code=40400`，`message=请求的资源不存在`，带 traceId        |
| 非法 JSON                  | HTTP 400，`code=40000`，`message=请求体必须是有效的 JSON`，带 traceId |
| 错误登录                   | HTTP 401，`code=40100`，`message=邮箱或密码错误`，带 traceId          |

### 3.2 认证生命周期（真实 API）

实际执行：

```text
LOGIN=0 USER=admin@doccrm.com COOKIE_COUNT=1
ME=0 EMAIL=admin@doccrm.com
REFRESH=0 NEW_TOKEN=True
LOGOUT=0 REVOKED=1
AFTER_LOGOUT_STATUS=401
AFTER_LOGOUT_REFRESH_STATUS=401
```

### 3.3 浏览器端到端（Playwright）

执行环境：Chrome/Chromium（Playwright），1440×900 与 1280×800。

| 场景                                          | 结果                    |
| --------------------------------------------- | ----------------------- |
| 打开登录页，TDesign 表单与品牌区渲染          | PASS                    |
| 使用真实管理员账号登录                        | PASS，跳转 `/workspace` |
| 工作台展示 MySQL/Redis/FalkorDB/Bull 全部正常 | PASS                    |
| 用户下拉菜单与 TDesign 确认弹窗               | PASS                    |
| 退出登录，跳转 `/login`                       | PASS                    |
| 访问不存在的前端路由，显示 404 页面           | PASS                    |
| 1280px 视口无水平滚动，侧边栏折叠             | PASS                    |
| 控制台无未解析组件警告                        | PASS                    |

说明：未登录访问页面时，前端会主动探测 `/auth/refresh` 并收到 401。这是会话恢复的预期行为，不是页面错误。

### 3.4 M0.1 安全回归

命令：

```powershell
pnpm security:check
pnpm infra:verify
```

结果：

```text
PASS .env 与 infra/docker/.env 均被 Git 忽略
PASS Windows 端口 6379/6380 仅监听回环地址
PASS 数据库端口 6379/6380 在 172.19.208.1 上不可访问
PASS 数据库端口 6379/6380 在 192.168.31.36 上不可访问
PASS Vite __open-in-editor 端点已阻断
PASS API 安全响应头已启用
PASS Redis 未认证访问被拒绝
PASS FalkorDB 未认证访问被拒绝
PASS Redis 重启后数据持久化
PASS FalkorDB 重启后数据持久化
```

认证安全实测：

```text
登录 Cookie: HttpOnly; SameSite=Lax; Path=/api/v1/auth; 无 Domain
Cache-Control: no-store
恶意 Origin 刷新: 403 / 40300
允许 Origin 刷新: 200
无 Origin 刷新: 200
Vite /__open-in-editor: 404（修复前 200）
Vite 恶意 Host: 403
```

## 4. 构建结果

| 产物                   | 结果 |
| ---------------------- | ---- |
| `packages/shared/dist` | 成功 |
| `apps/api/dist`        | 成功 |
| `apps/web/dist`        | 成功 |

Vite 提示主 chunk `1,618.95 kB`（gzip 435.07 kB）超过 500 kB，原因是 TDesign 全量引入。构建成功，列为后续优化项。

## 5. 安全扫描

命令：

```powershell
pnpm audit --prod --audit-level high
pnpm audit --audit-level critical
```

结果：

- 生产依赖：11 个 moderate，**0 high / 0 critical** → 通过门禁。
- 全仓库：28 个告警（4 low、23 moderate、1 high），**0 critical** → 通过门禁。
- 唯一 high：Vite 5 开发服务器（`GHSA-587h-7wmj-h5pm` / `CVE-2026-112942`）。M0.1 已阻断 `/__open-in-editor`、限制 `allowedHosts`、绑定回环并启用 `server.fs.strict`；版本级告警仍存在，正式修复需升级 Vite 6.4.6，见 ADR-0010。
- 生产 moderate 主要来自 `@nestjs/core`、`file-type`、`glob`、`minimatch`、`qs`、`uuid` 的传递依赖；当前无可用且不破坏冻结基线的完整升级路径。

## 6. 未解决问题

1. Vite 5 开发服务器 high 版本级告警（攻击端点已阻断，仅开发依赖）。需后续技术决策授权升级 Vite 6.4.6。
2. TDesign 全量引入导致构建体积告警。
3. GitCode CI 文件已创建，但因本阶段禁止 commit/push，尚未在远端实际触发；已完成本地等价全流程验证。
4. WSL 空闲退出会导致 Windows localhost 转发短暂失效，需要重新启动基础设施；已写入部署与故障排查文档。

## 7. M0 完成标准核对

- [x] Monorepo 工程结构完整。
- [x] Vue 3 前端真实运行（浏览器 E2E 验证）。
- [x] NestJS 后端真实运行。
- [x] 前后端 API 通信正常（真实登录/刷新/登出）。
- [x] TDesign 组件正常。
- [x] MySQL 8.4.13 真实连接。
- [x] TypeORM Migration 正常。
- [x] Migration 回滚和重新执行通过。
- [x] JWT 登录、刷新、登出正常。
- [x] Redis 7.4.12 真实连接。
- [x] FalkorDB 4.22.3 真实连接。
- [x] Windows 与 WSL2 网络连通。
- [x] 统一响应和异常机制正常。
- [x] 日志和 traceId 正常。
- [x] 健康检查正常。
- [x] Swagger 正常。
- [x] CI 基础流程完成（本地等价验证；远端待推送）。
- [x] 前后端构建通过。
- [x] TypeScript、Lint 和测试通过。
- [x] README 和部署文档完整。
- [x] 无密钥入库。
- [x] 无未经授权的技术栈变更。

## 8. M1 前置条件

1. 项目负责人确认 M0 报告，并授权进入 M1。
2. 确认 Vite 6.4.6 升级（ADR-0010）与 TDesign 按需加载优化计划。
3. 明确 M1 角色、部门、数据范围与权限矩阵，再实现 RBAC/数据范围 Guard。
4. 设计客户、联系人、线索、商机、报价、合同、回款等业务表与索引，逐表编写 Migration。
5. 定义 M1 业务 DTO、分页、错误码扩展与审计事件规范。
6. 将前端菜单、路由与权限能力接入现有布局，不提前开发 M2—M6。
7. 推送后首次运行 GitCode CI，确认远端 Runner 与依赖缓存策略。
8. 生产部署前完成 HTTPS、Cookie Secure、备份、监控与告警方案。
