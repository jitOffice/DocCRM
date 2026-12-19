# API 契约与 OpenAPI

## 2026-11-15 本地文档扩展

统一前缀 `/api/v1`，继承 JWT、DTO 白名单、后端业务数据授权与响应信封。下列接口对应第 9 个迁移，开发库尚未自动应用。

| 方法 | 路径 | 行为 |
| --- | --- | --- |
| GET | /documents/local | 已授权文档分页；businessType/businessId/category/status/name 过滤，名称关键词参数为 q |
| POST | /documents/local | multipart：file、businessType、businessId、name、category、可选 previousVersionId |
| GET | /documents/local/search | 正文 FULLTEXT 搜索；q 至少两字符，支持业务/分类过滤；默认最新可用版本 |
| GET | /documents/local/:id | 当前授权下的元数据与状态 |
| PATCH | /documents/local/:id | name/category 更新，必须携带 expectedUpdatedAt |
| GET | /documents/local/:id/chunks | 原文片段分页，含 ordinal/locator/text，再次校验当前授权 |
| GET | /documents/local/:id/download | 原始文件字节流，attachment + no-store，不包装 JSON |
| POST | /documents/local/:id/reindex | FAILED 重试或 READY 重建，增加 generation 防迟到任务覆盖 |
| DELETE | /documents/local/:id | 事务删除索引、标记删除、异步清理文件并保留审计 |

列表与搜索 page 默认 1、pageSize 默认 20（最大 50）。搜索结果含 documentId/chunkId/name/version/category/businessType/businessId/ordinal/locator/text/score，响应带 elapsedMs/total。传 documentId 可以显式检索历史版本。上传上限 10 MB，支持 UTF-8 TXT、DOCX、XLSX；PDF 明确拒绝。客户端不能提交 owner/department/tenant 或范围覆盖字段。写操作继承父业务 update 权限，FINANCE 授权规则没有变化。

## 1. 地址与版本

| 项目          | 值                                                                         |
| ------------- | -------------------------------------------------------------------------- |
| API 前缀      | `/api/v1`                                                                  |
| 健康检查      | `/health/live`、`/health/ready`、`/health/dependencies`（不经过 API 前缀） |
| Swagger UI    | `http://127.0.0.1:3000/api/docs`                                           |
| OpenAPI JSON  | `http://127.0.0.1:3000/api-json`                                           |
| 认证方式      | `Authorization: Bearer <accessToken>`                                      |
| Refresh Token | HttpOnly Cookie `doccrm_refresh`，Path `/api/v1/auth`                      |

通过 `API_PREFIX` 环境变量控制业务前缀，默认 `api/v1`。M0 不启用独立的版本路由段，版本体现在 URL 前缀中。

## 2. 统一响应

成功：

```json
{
  "code": 0,
  "message": "success",
  "data": {},
  "traceId": "082f446a-4eb5-4876-9924-013dbcbc12fe"
}
```

失败：

```json
{
  "code": 40100,
  "message": "邮箱或密码错误",
  "data": null,
  "traceId": "082f446a-4eb5-4876-9924-013dbcbc12fe"
}
```

- `traceId` 同时写入响应头 `x-trace-id`；客户端可传入合法 `x-trace-id` 进行链路串联。
- 成功响应由 `ResponseInterceptor` 统一包裹。
- 所有异常由 `AllExceptionsFilter` 统一处理，5xx 只返回通用安全消息。
- 健康检查也使用同一包裹；探针需判断 HTTP 状态码与 `data.status`。

## 3. 错误码

| code    | HTTP    | 场景                                          |
| ------- | ------- | --------------------------------------------- |
| `0`     | 200/201 | 成功                                          |
| `40000` | 400     | DTO 校验失败、未知字段                        |
| `40100` | 401     | 未登录、Access Token 失效、Refresh Token 失效 |
| `40300` | 403     | 无权限                                        |
| `40400` | 404     | 资源不存在                                    |
| `40900` | 409     | 状态冲突                                      |
| `42200` | 422     | 不可处理实体                                  |
| `42900` | 429     | 登录失败次数过多                              |
| `50000` | 500     | 服务内部错误                                  |
| `50300` | 503     | 依赖不可用 / 未就绪                           |

## 4. 认证接口

### 4.1 登录

`POST /api/v1/auth/login`

请求：

```json
{
  "email": "admin@doccrm.com",
  "password": "your-password"
}
```

- `email`：合法邮箱，最长 191，服务端统一小写。
- `password`：8—128 位。

成功 `200`：

```json
{
  "code": 0,
  "message": "success",
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIs...",
    "tokenType": "Bearer",
    "expiresIn": 900,
    "user": {
      "id": "2f6b5a3c-1f58-4a86-9f86-6f8a7d8b5c11",
      "username": "admin",
      "email": "admin@doccrm.com",
      "displayName": "系统管理员",
      "phone": null,
      "status": "ACTIVE",
      "primaryDepartmentId": null,
      "lastLoginAt": "2026-11-13T01:30:00.000Z",
      "createdAt": "2026-11-13T01:00:00.000Z"
    }
  },
  "traceId": "..."
}
```

响应头同时下发：

```text
Set-Cookie: doccrm_refresh=<opaque-token>; Max-Age=604800; Path=/api/v1/auth; HttpOnly; SameSite=Lax
Cache-Control: no-store
Pragma: no-cache
```

Refresh Cookie 属性：

| 属性       | 值                             | 说明                |
| ---------- | ------------------------------ | ------------------- |
| `HttpOnly` | 是                             | JavaScript 不可读取 |
| `SameSite` | `Lax`                          | 阻止跨站 POST 携带  |
| `Secure`   | 开发 `false` / 生产强制 `true` | 生产必须 HTTPS      |
| `Path`     | `/api/v1/auth`                 | 仅认证接口携带      |
| `Domain`   | 未设置                         | host-only           |

失败：

- `400/40000`：参数校验失败。
- `401/40100`：邮箱或密码错误（不区分用户是否存在）。
- `429/42900`：同一 IP + 邮箱在窗口期内失败次数过多。

### 4.2 刷新

`POST /api/v1/auth/refresh`

- 无请求体；从 HttpOnly Cookie 读取 Refresh Token。
- **Origin 校验**：浏览器请求的 `Origin`/`Referer` 必须命中 `CORS_ORIGINS`；无 Origin 但 `Sec-Fetch-Site: cross-site` 的请求被拒绝；无 Origin 的非浏览器客户端放行。
- 每次刷新执行轮换：旧令牌立即撤销，新令牌写入同一 family。
- 旧令牌再次使用会触发重放检测，整个 family 被撤销。
- 成功返回与登录相同的 `data` 结构，并下发新 Cookie。
- 缺失/过期/已撤销的令牌返回 `401/40100`。
- 来源不受信任返回 `403/40300`（`请求来源不受信任`）。

### 4.3 登出

`POST /api/v1/auth/logout`

- 需要 `Authorization: Bearer <accessToken>`。
- 撤销当前用户全部未撤销 Refresh Token。
- 当前 Access Token 的 `jti` 写入 Redis 拒绝列表直至自然过期。
- 清除 Cookie。

成功 `200`：

```json
{
  "code": 0,
  "message": "success",
  "data": {
    "revokedSessions": 2
  },
  "traceId": "..."
}
```

### 4.4 当前用户

`GET /api/v1/auth/me`

- 需要 Bearer Access Token。
- 返回 `data` 为当前用户对象。
- 登出后的 Access Token 会因 Redis 拒绝列表返回 `401/40100`。

## 5. 健康检查

### `GET /health/live`

```json
{
  "code": 0,
  "message": "success",
  "data": {
    "status": "ok",
    "service": "doccrm-api",
    "version": "0.1.0",
    "timestamp": "2026-11-13T01:43:52.183Z",
    "uptimeSeconds": 74.58
  },
  "traceId": "..."
}
```

### `GET /health/ready`

检查 MySQL 与 Redis。任一不可用返回 HTTP 503：

```json
{
  "code": 0,
  "message": "success",
  "data": {
    "status": "degraded",
    "dependencies": {
      "mysql": { "status": "down", "latencyMs": null, "reason": "Error" },
      "redis": { "status": "up", "latencyMs": 2.1 }
    }
  },
  "traceId": "..."
}
```

注意：就绪失败时 HTTP 状态码为 503，但响应仍保持统一包裹（`code` 仍为 0，因为这是健康报告而非请求异常）。探针必须检查 HTTP 状态码和 `data.status`。

### `GET /health/dependencies`

始终返回 200，包含 MySQL、Redis、FalkorDB、Bull 队列状态；用于诊断，不作为 readiness 门槛。

## 6. 分页规范

共享契约位于 `packages/shared`：

```ts
interface PaginationQuery {
  page: number; // 从 1 开始，默认 1
  pageSize: number; // 默认 20，最大 100
}

interface PaginatedData<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}
```

后端 `PaginationQueryDto` 提供 TDesign/OpenAPI 字段描述与校验，已注册到 Swagger `components.schemas`。M1 业务接口必须复用该规范，不得自定义分页字段名。

示例响应：

```json
{
  "code": 0,
  "message": "success",
  "data": {
    "items": [],
    "page": 1,
    "pageSize": 20,
    "total": 0,
    "totalPages": 0
  },
  "traceId": "..."
}
```

## 7. Swagger / OpenAPI 使用

1. 启动 API：`pnpm dev` 或 `pnpm --filter @doccrm/api start:dev`。
2. 打开 `http://127.0.0.1:3000/api/docs`。
3. 调用 `POST /api/v1/auth/login` 获取 `accessToken`。
4. 点击 Swagger 右上角 **Authorize**，输入 Access Token（无需手动加 `Bearer` 前缀，Swagger 自动添加）。
5. 调用受保护接口。
6. `GET /api-json` 获取 OpenAPI 3 JSON，可用于生成客户端 SDK 或契约测试。

Swagger 文档包含：

- 认证接口请求/响应 DTO 字段说明。
- 统一错误 DTO、分页 DTO。
- Bearer 认证方案。
- API 描述与健康检查说明。

M0 的 OpenAPI 快照位于 `docs/api/openapi.json`（由运行中的服务导出，仅作参考；以运行时文档为准）。

## 8. 调用示例

PowerShell：

```powershell
$login = Invoke-RestMethod -Uri 'http://127.0.0.1:3000/api/v1/auth/login' `
  -Method Post -ContentType 'application/json' `
  -Body (@{ email='admin@doccrm.com'; password='<password>' } | ConvertTo-Json)

$me = Invoke-RestMethod -Uri 'http://127.0.0.1:3000/api/v1/auth/me' `
  -Headers @{ Authorization = "Bearer $($login.data.accessToken)" }
```

刷新令牌依赖 Cookie，请使用支持 Cookie 的客户端（浏览器、Postman Cookie Jar、PowerShell `WebRequestSession`）。

## 9. 安全约定

- 生产环境必须 HTTPS，并设置 `AUTH_COOKIE_SECURE=true`。
- 前端只把 Access Token 放在内存；不要写入 localStorage。
- 不要记录 `Authorization`、Cookie、密码、Refresh Token。
- 4xx 消息可以展示给用户；5xx 消息为通用文案，内部细节只进入服务端日志。
- 认证失败不区分用户是否存在，避免账号枚举。
- `CORS_ORIGINS` 必须是明确的 http(s) origin，禁止 `*`；Refresh 请求会校验 Origin/Referer。
- `AUTH_COOKIE_SAME_SITE=none` 时必须同时启用 `AUTH_COOKIE_SECURE=true`。
- 认证响应使用 `Cache-Control: no-store`；API 返回 `X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: no-referrer`。

## 10. M1-A 组织与权限接口

所有管理接口位于 `/api/v1/admin/*`，要求 Bearer Access Token 与对应功能权限。权限拒绝统一返回 `40300 / 没有访问该资源的权限`。

### 10.1 接口与权限映射

| 方法   | 路径                                     | 权限                        |
| ------ | ---------------------------------------- | --------------------------- |
| GET    | `/admin/users`                           | `system:user:read`          |
| POST   | `/admin/users`                           | `system:user:create`        |
| GET    | `/admin/users/:id`                       | `system:user:read`          |
| PATCH  | `/admin/users/:id`                       | `system:user:update`        |
| POST   | `/admin/users/:id/disable`               | `system:user:disable`       |
| POST   | `/admin/users/:id/enable`                | `system:user:disable`       |
| POST   | `/admin/users/:id/roles`                 | `system:role:assign`        |
| GET    | `/admin/departments`                     | `system:department:read`    |
| POST   | `/admin/departments`                     | `system:department:create`  |
| GET    | `/admin/departments/:id`                 | `system:department:read`    |
| PATCH  | `/admin/departments/:id`                 | `system:department:update`  |
| POST   | `/admin/departments/:id/disable`         | `system:department:disable` |
| POST   | `/admin/departments/:id/enable`          | `system:department:disable` |
| DELETE | `/admin/departments/:id`                 | `system:department:disable` |
| GET    | `/admin/departments/:id/members`         | `system:department:read`    |
| POST   | `/admin/departments/:id/members`         | `system:department:update`  |
| DELETE | `/admin/departments/:id/members/:userId` | `system:department:update`  |
| GET    | `/admin/roles`                           | `system:role:read`          |
| POST   | `/admin/roles`                           | `system:role:create`        |
| GET    | `/admin/roles/:id`                       | `system:role:read`          |
| PATCH  | `/admin/roles/:id`                       | `system:role:update`        |
| GET    | `/admin/roles/:id/permissions`           | `system:role:read`          |
| PUT    | `/admin/roles/:id/permissions`           | `system:role:update`        |
| GET    | `/admin/roles/:id/data-scopes`           | `system:role:read`          |
| PUT    | `/admin/roles/:id/data-scopes`           | `system:role:update`        |
| GET    | `/admin/roles/:id/members`               | `system:role:read`          |
| GET    | `/admin/permissions`                     | `system:permission:read`    |
| GET    | `/admin/audit-logs`                      | `system:audit:read`         |

### 10.2 `GET /auth/me`

返回服务端计算的完整授权档案：

```json
{
  "id": "uuid",
  "username": "admin",
  "email": "admin@doccrm.com",
  "displayName": "系统管理员",
  "phone": null,
  "status": "ACTIVE",
  "primaryDepartmentId": "uuid",
  "lastLoginAt": "2026-11-13T01:30:00.000Z",
  "createdAt": "2026-11-13T01:00:00.000Z",
  "primaryDepartment": {
    "id": "uuid",
    "name": "总部",
    "code": "HQ",
    "type": "COMPANY",
    "parentId": null,
    "status": "ACTIVE"
  },
  "teams": [],
  "roles": [{ "id": "uuid", "code": "SYS_ADMIN", "name": "系统管理员", "isSystem": true }],
  "permissions": ["system:user:read", "system:audit:read"],
  "dataScopes": [
    {
      "resourceCode": "customer",
      "action": "read",
      "scopeType": "SELF",
      "includeDescendants": false
    }
  ]
}
```

前端不得提交 `userId`、`departmentId`、`permissions` 或 `dataScopes` 来决定授权结果。用户停用或 `auth_version` 变化后，旧 Access Token 返回 `40100`；角色/权限/数据范围变化在下一请求立即生效。

### 10.3 用户状态

`ACTIVE`、`DISABLED`、`LOCKED`。停用用户会撤销 Refresh Token、递增 `auth_version` 并拒绝旧 Access Token；启用后需要重新登录。

## CRM 与财务增量（2026-11-13）

当前 OpenAPI 快照来自运行中的真实 API，包含 CRM、报价、合同、付款计划、回款、审计和显式共享接口。模块说明见 [CRM MVP](../m1-b-crm-mvp.md)、[财务闭环](../m1-c-finance.md)。金融金额均为 Decimal 字符串，内容更新使用 expectedVersion；回款使用 UUID idempotencyKey。SYS_ADMIN 没有隐式业务、财务权限；所有关联对象和列表继续检查限制性 AND 数据范围。

JitWord 真实联调按本轮顺序暂缓；既有 SDK 会话模块的接口与测试状态以 docs/jitword-integration-status.md 为准，不用测试替身证明真实接通。

## 2026-11-15 AI、图谱、业务智能及 M6 增量

本轮再新增 `/service/tickets`（编辑/分派/受理/状态/记录/时限/人工评价/附件/统计）与 `/customer-success/plans`（人工健康评估/续约增购/计划状态/确认任务与商机/真实合同达成/统计）。后端均校验当前父业务权限、功能权限及数据范围，变更使用 expectedVersion；附件下载是原始字节响应。详见 roadmap 的 m6-service-tickets-delivery-report.md 和 m6-customer-success-delivery-report.md，精确 DTO 由 OpenAPI 导出。

API 都位于 `/api/v1` 并经过认证；当前完整路由、DTO 枚举及约束由 `openapi.json` 从隔离测试应用导出。具体实现与验证边界见 roadmap 阶段报告。

| 路径 | 操作与约束 |
| --- | --- |
| ai/providers | GET/POST；PUT :id 要求 expectedVersion；POST :id/default、test；密钥写入后不回传 |
| ai/availability、ai/calls、ai/tools | 默认模型状态、当前用户调用记录、固定工具清单 |
| ai/conversations、ai/conversations/:id/runs、ai/runs/:id | 当前用户会话及任务；引用撤权后隐藏正文/证据 |
| ai/runs、ai/runs/:id/cancel | POST 持久任务及终止；每个用户最多一个活跃任务 |
| ai/runs/:id/drafts、ai/drafts/:id/confirm、reject | 草稿 GET/POST；明确 confirmed=true + expectedUpdatedAt 后事务创建正式任务；拒绝幂等并有审计 |
| ai/business/options、ai/business/:id | 六类对象的当前授权指标；analysisType/analysisId 可传入 ai/runs，必须成对 |
| graph/search、query | 固定结构化查询，不接受 Cypher；深度 1–3、最多 150 节点；MySQL 当前授权回源 |
| graph/status、consistency、events/:id/retry、rebuild、rebuild/:id/retry | 管理权限；计数核查不代表全部边一致性证明 |
| crm/lifecycle/duplicates、pool | GET，kind=customer/lead；重复检测只看当前可见记录；公海仅展示摘要 |
| crm/lifecycle/customers或leads/:id/release、claim | POST，expectedUpdatedAt + reason；后端功能与数据范围双重校验 |
| delivery/projects、:id、:id/milestones、:id/history | 项目列表/创建/详情、交付任务列表/创建、当前有权访问的审计；只关联已签署合同 |
| delivery/projects/:id/state、:id/milestones/:milestoneId/state | POST，expectedVersion + status + reason；提交任务需 progress=100，验收需 acceptanceReference |

本地资料的业务类型增加 delivery，继承交付、合同、客户三层授权；协同 JitWord 绑定仍为原先四类。交付/财务状态变更互相检查约束，不存在绕过回款、审批或人工确认的 AI 接口。


## 2026-11-16 M6 第一阶段

以下均在 /api/v1 下，JWT + DTO 白名单 + 后端范围校验。完整 DTO 见同步导出的 openapi.json。

| 方法 | 路径 | 权限/用途 |
| --- | --- | --- |
| GET/POST | /contracts/:id/amendments | contract:read / contract:amend；分页记录/申请草稿 |
| PATCH | /contracts/:id/amendments/:amendmentId | contract:amend；expectedVersion、reason、proposed |
| POST | /contracts/amendments/:id/apply | contract:apply-amendment；expectedVersion；只允许已通过且原版本匹配 |
| POST | /approvals/submit | 原 approval:submit；新增 businessType=contract_amendment |
| POST | /approvals/:id/approve、reject、withdraw | 原审批权限，意见、任务及当前参与者范围保持 |
| GET | /delivery/projects/:id/assignees | ops:delivery:reassign；合法接收人/团队 |
| POST | /delivery/projects/:id/reassign | ops:delivery:reassign + update；ownerId、departmentId、可选 teamId、reason、expectedVersion |
| GET | /delivery/projects/:id/handovers | ops:delivery:read；交接快照和站内通知记录结果 |
| GET | /business-overview | bi:overview:read；start/end、departmentId、ownerId、businessType |
| GET | /business-overview/choices | bi:overview:read；仅授权事实中部门/人员 |
| GET | /business-overview/records/:kind | bi:overview:read；相同筛选及 page/pageSize 下钻 |
| GET | /business-overview/customers/:id/lifecycle | crm:customer:read；每一关联模块另行授权 |

合同申请字段限 name/amount/signDate/effectiveDate/expiryDate/archiveReference/description。保留原币种和业务关联。400 为字段/日期/关系不合法，403 为无功能权限或范围拒绝，404 为当前不可读记录，409 为状态/版本/重复/财务约束冲突。具体业务错误为中文。

原工单创建/编辑新增可选 deliveryId，原客户成功创建/编辑新增可选 ticketId，交付列表新增 contractId 筛选。不会根据一个关联 ID 自动生成业务记录。合同重复报价关联在原报价锁中拒绝。

生命周期完整分页：GET /business-overview/customers/:id/records/:kind，要求 crm:customer:read 及目标模块当前授权；page/pageSize 分页，路径客户 ID 强制覆盖查询参数，不能越权切换客户。

## 2026-11-16 第三轮修复接口

隔离应用重新导出的 openapi.json 为 180 路径 / 237 操作。以下沿用 /api/v1、JWT、当前功能与数据范围，不新增跨范围授权。

| 方法 | 路径 | 变化 |
| --- | --- | --- |
| GET | /customer-success/plans/:id/link-issues | 当前有权计划的关系异常及待确认规则，不自动修改历史数据 |
| POST | /customer-success/plans/:id/repair-links | expectedVersion、reason；计划 read/update + 当前工单 read/update；按工单真实父关系事务修复 |
| GET | /delivery/projects/:id/assignees | q、departmentId、teamId、page、pageSize；授权/业务过滤后分页，合法额外部门/团队组合 |
| GET | /service/tickets | contractId 精确筛选或 withoutContract=true；与 customerId/q 同在服务端分页前应用 |
| GET | /delivery/projects | contractId/q + page/pageSize，前端远程选择不再固定前 100 条 |

生命周期 events 增加 target：回款为 {businessType:'receipt',recordId:planId,receiptId,planId}，付款计划为 {businessType:'payment',recordId:planId,planId}；其他类型为 {businessType,recordId}。所有目标当前授权回源；付款计划不存在或撤权则不输出失效回款目标。前端用既有 Finance 计划详情路由，不依赖当前 receipt 分页。

RENEWAL 可建纯意向草稿和补原合同，但执行/IN_PROGRESS/AT_RISK/WON 因原合同有效状态规则待业务确认返回 409 中文阻断；缺原合同或跨客户等已知错误返回 400/404。同一结果合同多计划复用也明确 409 待确认，不将临时阻断描述为永久唯一业务规则。

BI records 即使带 customerId 仍使用指标范围与非取消过滤；客户独立 records 路径才启用历史模式。合同 PATCH 绑定报价与创建执行相同互斥锁/自排除检查，审批和签署拒绝历史重复有效合同。


## 2026-11-17 M6 收尾增量接口（覆盖上文同名旧规则）

- 工单负责人 GET /service/tickets/:id/assignees 接收 q/departmentId/teamId/page/pageSize，返回 items/total/page/pageSize。有效权限、父业务读取范围及候选数据范围在SQL分页前计算；不会取前100人后过滤。
- 交付候选保持同一分页契约，返回 ownerId/departmentId/teamId/key 合法元组；有效角色/权限/范围关系预聚合，不逐候选查询。
- GET /contracts 增加 excludeStatus=VOID、signedOnly=true、availableOutcome=true、excludeId；过滤在服务器COUNT/LIMIT前完成，后者三项仅用于合同。
- GET /business-overview/customers/:id/lifecycle 增加 page/pageSize/q；q搜索摘要、动作和操作人姓名。返回 eventTotal/eventPage/eventPageSize，events.actorName及原target追溯结构。无最近200条硬截断。
- 文档绑定businessType增加ticket/delivery/success，继续由当前actor及真实父业务授权；关闭/解决/验收/结束状态仅允许只读出票。相关状态、关系、改派及父业务权限变化会撤销关联会话。
- 用户已确认续约规则：原合同SIGNED或COMPLETED即可执行，expiryDate已到期不阻止续约；结果合同只归属一个计划，合同锁和READ COMMITTED隔离防重复并发。缺原合同、草稿/作废原合同、跨客户或原合同本身作为结果仍拒绝。
- 模型调用只允许私有IP或回环；localhost固定回环，公网/任意DNS拒绝，已有精确来源白名单和禁止跳转继续生效。工作台使用PRIVATE_MODEL_REQUIRED中文提示；不会将策略错误误报为证据撤权。
- 工单附件Bull每60秒清理，5次指数退避；保留墓碑与成功/失败审计，旧未引用上传宽限24小时；活跃及其他业务引用不清理。测试使用临时目录与独立数据库，不在开发库清理文件。

当前JitWord实际关闭，模型配置为空；离线协议测试不能作为真实JitWord/模型验收。完整边界见 docs/testing/m6-final-closeout-2026-11-17.md。
