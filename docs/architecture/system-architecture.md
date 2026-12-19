# DocCRM M0 系统架构

本文保留历史阶段描述。2026-11-15 本地文档扩展见 [ADR-0014](../decisions/ADR-0014-local-document-index.md)，当前状态见 [连续开发进度](../roadmap/development-progress.md)；不能依据下面的早期模块清单判断整个产品完成。

## 1. 架构目标

M0 的目标是建立模块化单体（Modular Monolith）工程基线，而不是 CRM 业务实现。架构必须满足：

- 单一仓库、统一依赖与工具链。
- 前后端共享 API 契约。
- 统一认证、异常、响应、日志、traceId、健康检查与文档。
- 数据库结构全部通过 Migration 管理。
- Redis、FalkorDB、异步队列等基础设施可独立诊断。
- 后续 M1—M6 可在现有模块边界内扩展，不推翻工程底座。

## 2. 总体结构

```text
┌──────────────────────────────────────────────────────────────┐
│                        apps/web (Vue 3)                      │
│  Vue Router 4 + Pinia + TDesign Vue Next + Axios             │
│  页面：登录 / 工作台 / 404；布局：侧边栏 + 顶栏 + 内容区       │
└──────────────────────────────┬───────────────────────────────┘
                               │ HTTP /api/v1
                               │ JWT Access Token + HttpOnly Cookie
┌──────────────────────────────▼───────────────────────────────┐
│                        apps/api (NestJS 10)                  │
│                                                              │
│  TraceMiddleware → JwtAuthGuard → ValidationPipe             │
│  → Controller → Service → Repository                         │
│  → ResponseInterceptor / AllExceptionsFilter                 │
│                                                              │
│  Auth │ Users │ Health │ Logging/Audit │ Queue │ Redis │ Graph│
└───────┬───────────────┬───────────────────┬──────────────────┘
        │               │                   │
        │ TypeORM       │ ioredis + Bull    │ ioredis GRAPH.QUERY
┌───────▼──────┐ ┌──────▼───────┐ ┌─────────▼───────────────┐
│ MySQL 8.4.13 │ │ Redis 7.4.12 │ │ FalkorDB 4.22.3         │
│ Windows 服务 │ │ WSL2 Docker  │ │ WSL2 Docker :6380       │
└──────────────┘ └──────────────┘ └─────────────────────────┘
```

`packages/shared` 只存放跨端契约类型与常量，不包含业务逻辑，也不依赖 NestJS 或 Vue。

## 3. 请求生命周期

1. **TraceMiddleware**：读取合法 `x-trace-id`，否则生成 UUID；写入请求上下文、响应头和 AsyncLocalStorage。
2. **JwtAuthGuard**：全局 Guard；`@Public()` 路由跳过；校验 Bearer Access Token、Redis 拒绝列表、用户状态与 `auth_version`。
3. **PermissionGuard**：全局 Guard；读取 `@RequirePermissions()` 元数据，从数据库计算启用角色的功能权限，默认拒绝。
4. **ValidationPipe**：白名单、禁止未知字段、类型转换、DTO 校验。
5. **Controller / Service**：业务编排；M1-A 包含认证、RBAC、组织、用户、角色、审计与健康检查。
6. **ResponseInterceptor**：成功响应包装为 `{ code: 0, message: 'success', data, traceId }`。
7. **AllExceptionsFilter**：所有异常统一映射为错误码与安全消息；5xx 不向前端暴露内部细节。
8. **RequestLoggingInterceptor**：记录方法、路径、状态码、耗时、traceId、用户 ID、错误类型。

认证路由位于 `/api/v1/auth/*`；健康检查位于根路径 `/health/*`，通过全局前缀排除，便于探针直接访问。Swagger 位于 `/api/docs`，OpenAPI JSON 位于 `/api-json`。

## 4. 后端模块

| 模块       | 责任                                              |
| ---------- | ------------------------------------------------- |
| `config`   | 环境变量加载、Joi 校验、类型化配置                |
| `database` | TypeORM 数据源、实体、Migration、连接池           |
| `common`   | 装饰器、过滤器、拦截器、中间件、DTO、工具         |
| `auth`     | 登录、JWT、Refresh Token、Cookie、Guard、令牌服务 |
| `users`    | 用户实体访问、Argon2id 密码服务                   |
| `rbac`     | 组织、用户、角色、权限、数据范围、审计与管理 API  |
| `redis`    | ioredis 连接、限流、Access Token 拒绝列表         |
| `graph`    | FalkorDB 连接、`GRAPH.QUERY` 基础查询诊断         |
| `queue`    | Bull 根配置、system 队列、最小处理器              |
| `logging`  | Winston 配置、敏感字段脱敏、审计日志落库          |
| `health`   | 存活、就绪、依赖诊断                              |

模块之间通过 Service 注入协作；M0 不引入领域事件总线或复杂分层，避免过度设计。

## 5. 认证与令牌生命周期

### 5.1 登录

```text
POST /api/v1/auth/login
  → Redis 登录失败限流检查（IP + email 哈希）
  → 查询 sys_user（email 唯一）
  → Argon2id 校验密码（未知用户执行 dummy 校验以降低时序差异）
  → 更新 last_login_at
  → 生成 Access JWT + 随机 Refresh Token
  → Refresh Token 仅保存 HMAC-SHA256(pepper) 哈希
  → 设置 HttpOnly Cookie，返回 Access Token 与用户信息
  → 写审计日志 auth.login.succeeded / auth.login.failed
```

### 5.2 Access Token

- 算法：HS256，密钥来自 `JWT_ACCESS_SECRET`。
- 载荷：`sub`、`email`、`name`、`type=access`、`jti`、`iss`、`aud`、`iat`、`exp`。
- 默认有效期：900 秒。
- 传递方式：`Authorization: Bearer <token>`。
- 前端仅保存在内存（Pinia 外部 token holder），不写入 localStorage。

### 5.3 Refresh Token

- 48 字节随机值，Base64URL 编码。
- 仅通过 HttpOnly、SameSite=Lax Cookie `doccrm_refresh` 下发，路径为 `/api/v1/auth`。
- 数据库 `sys_refresh_token` 保存 HMAC-SHA256 哈希、family_id、过期时间、撤销时间、替换令牌 ID、IP、User-Agent。
- 默认有效期：7 天。
- 每次刷新执行一次性轮换：旧令牌撤销，新令牌写入同一 family。
- 旧令牌被再次使用时，视为令牌重放，撤销整个 family。
- 刷新请求校验 `Origin`/`Referer` 是否在 CORS 白名单内；无 Origin 但 `Sec-Fetch-Site: cross-site` 的请求拒绝。
- 刷新事务使用 `pessimistic_write` 行锁，降低并发重放窗口。

### 5.4 登出

`POST /api/v1/auth/logout` 需要有效 Access Token：

1. 撤销该用户全部未撤销 Refresh Token。
2. 将当前 Access Token 的 `jti` 写入 Redis 拒绝列表，TTL 为令牌剩余寿命。
3. 清除 Refresh Cookie。
4. 写审计日志。

Redis 不可用时，刷新令牌仍会被数据库撤销；Access Token 拒绝列表检查采用 fail-open 并记录警告，令牌会在自然过期后失效。该取舍记录于 ADR-0003。

### 5.5 前端会话恢复

页面加载时路由守卫调用 `initialize()`，通过 HttpOnly Cookie 调用 `/auth/refresh`：

- 成功：内存中恢复 Access Token 与用户信息。
- 失败：清除本地状态；受保护路由跳转登录页。

Axios 响应拦截器在 `401/40100` 时执行单飞刷新并重试原请求；刷新失败则清理会话并跳转登录页。

## 6. 统一错误码

| code    | HTTP    | 含义                    |
| ------- | ------- | ----------------------- |
| `0`     | 200/201 | 成功                    |
| `40000` | 400     | 参数校验失败            |
| `40100` | 401     | 未认证或登录失效        |
| `40300` | 403     | 无权限                  |
| `40400` | 404     | 资源不存在              |
| `40900` | 409     | 状态冲突                |
| `42200` | 422     | 不可处理实体            |
| `42900` | 429     | 请求过于频繁            |
| `50000` | 500     | 服务内部错误            |
| `50300` | 503     | 依赖不可用 / 服务未就绪 |

未知 4xx 使用 `HTTP 状态码 × 100`；所有 5xx 映射为 `50000`。

## 7. 日志与审计

结构化日志字段：

- `timestamp`、`level`、`message`。
- `traceId`。
- `method`、`path`、`statusCode`、`durationMs`。
- `userId`（已认证时）。
- `errorType`、`errorMessage`、`stack`（仅服务端日志）。

敏感字段按 key 正则脱敏：`password|passwd|pwd|secret|token|authorization|cookie|credential|api-key`。Winston 同时输出控制台与 `apps/api/logs/api.log`（启动目录为 `apps/api` 时）。

`sys_operation_log` 记录认证审计事件：登录成功/失败/限流、刷新成功、令牌重放、登出。元数据不包含密码或明文令牌。

## 8. 健康检查语义

| 端点                       | 语义                                  | 失败行为                           |
| -------------------------- | ------------------------------------- | ---------------------------------- |
| `GET /health/live`         | API 进程存活                          | 进程不可用时无响应                 |
| `GET /health/ready`        | API + MySQL + Redis 就绪              | 任一依赖不可用返回 HTTP 503        |
| `GET /health/dependencies` | MySQL、Redis、FalkorDB、Bull 队列诊断 | 始终返回 200，状态为 `ok/degraded` |

FalkorDB 是 M0 基础设施诊断项，但不参与 readiness 判定；M4 知识图谱上线后可根据业务需要调整。所有健康响应仍使用统一响应包裹，探针应同时检查 HTTP 状态码与 `data.status`。

## 9. 前端架构

```text
src/
├── layouts/AppLayout.vue        # 侧边栏 + 顶栏 + 内容区
├── views/LoginView.vue          # 真实后端登录
├── views/WorkspaceView.vue      # M0 状态工作台（非 M1 业务）
├── views/NotFoundView.vue       # 404
├── router/                      # 路由与认证守卫
├── stores/auth.ts               # 用户、初始化、登录/登出
├── services/http.ts             # Axios 实例、拦截器、单飞刷新
├── services/auth.ts             # 认证 API
├── services/health.ts           # 依赖诊断 API
├── components/global/           # 全局组件注册
└── assets/styles/               # TDesign 设计令牌覆盖
```

- 全站只使用 TDesign Vue Next，不混用其他组件库。
- PC 优先，设计基准 1440px，兼容 1280px；布局使用弹性宽度和断点折叠侧边栏。
- 全局组件：`AppPageHeader`、`AppStatusTag`、`AppErrorBoundary`。
- 工作台只展示 M0 基础设施状态与能力说明，不包含 M1 业务页面。

## 10. M1 扩展点

- `src/modules` 或按业务域新增 NestJS 模块：customers、contacts、leads、opportunities、quotes、contracts、payments。
- 新增业务表必须通过 Migration；先设计实体与索引，再生成迁移。
- 角色、部门、数据范围与权限矩阵在 M1 引入；Guard 已提供全局认证骨架，可叠加 RBAC/数据范围 Guard。
- 共享 DTO/分页/错误码契约放在 `packages/shared`。
- 业务审计事件复用 `AuditService`，补充 `resourceType/resourceId`。
- 知识图谱只在 M4 使用 FalkorDB；M0 不提前建立图模型。

## 11. 2026-11-15 已实现扩展

本轮 OperationsModule 新增 TicketService（工单及私有附件、追加记录、时限和人工评价）与 SuccessPlanService（人工健康依据、续约增购、任务/商机/实际合同联动）。继续使用统一 DataScope、MySQL 事务、审计、通知扫描和图谱 Outbox。服务角色不自动取得财务权限，人工登记的反馈及计划金额不冒充外部客户门户、真实收入或 AI 预测。

`AiModule` 复用本地全文检索，保存 Provider、会话、队列任务、步骤和待确认草稿。Provider 通过受信来源的原生 HTTP Chat Completions 调用；持久密钥加密，生成结果与证据均重新执行当前授权检查。固定工具编排与人工确认共用 CRM 的事务写入，不建立第二套业务事实源。

`KnowledgeGraphModule` 将 TypeORM 同事务 Outbox 投影到 FalkorDB，按源对象序列化幂等更新；前端查询结果回源 MySQL 检查节点、边和数据范围。投影只存标识及关系。图谱范围现包括 M1 对象、资料、组织、交付项目与交付任务；FalkorDB 不能决定业务权限或金额。

业务智能在同一 AI 流程中增加授权指标快照，事实与计算分开，历史引用记录撤权后隐藏结果。当前关联指标为最近 200 条的有限样本，不能用作全库 BI 或校准预测。

公海和去重扩展现有 CrmService。`OperationsModule` 实现交付项目与任务；授权要求独立业务数据范围及父合同/客户权限同时满足，业务状态、验收、资料、图谱和通知有实际联动。服务工单、客户成功、合同变更和更多经营 BI 仍待继续开发。以上均为单租户运行，不宣称已经实现多租户隔离。
