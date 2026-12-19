# M1-G2：JitWord 会话授权与编辑器接入记录

日期：2026-11-15  
分支：`feature/m1-g-jitword-document-foundation`  
工作区：未提交、未推送。未切换分支、未 reset。

## 1. 本轮目标

在 M1-G1 业务文档关联基础上，打通 CRM 业务权限、JitWord 一次性 ticket、会话持久化、撤销补偿与前端 SDK v1 编辑器入口。真实凭据联调单独列为待办，不把测试替身当作远端成功。

## 2. 后端实现

### 会话记录

新增 `biz_jitword_session` 和 `JitwordSessionEntity`，保存：

- CRM 业务文档关联、业务类型与业务 ID
- 当前访问用户、JitWord docId、页面来源
- READ / EDIT 权限快照
- 远端 `jti`、会话到期时间
- ISSUING / ACTIVE / REVOKE_PENDING / REVOKED / EXPIRED / FAILED 状态
- 撤销原因、重试计数、最近错误码、时间戳

不保存 ticket 明文。ticket 只在签发接口响应中返回，且响应设置 `Cache-Control: no-store`。

### 权限校验

- 先读取当前 ACTIVE 文档关联和父业务记录。
- 由 CRM PermissionService + DataScopeService 决定 READ / EDIT，不信任前端传来的权限。
- 合同只有 DRAFT 状态允许编辑；已转化线索和已关闭商机不能编辑。
- 签票前与远端签票后重新校验，防止签票过程中业务权限发生变化。
- 文档关联已解除、父业务不可访问或权限重算失败时拒绝返回票据。

### 撤销与补偿

- 新增当前用户关闭自己的会话接口。
- 文档关联归档、用户停用、角色权限/数据范围变更、部门范围/成员变更、业务对象 owner/team 变化、共享变化、线索转化、商机关闭、合同状态变化和合同归档均触发撤销。
- Bull `jitword` 队列处理远端撤销；失败指数退避重试，启动时重新装载 REVOKE_PENDING。
- 每个 ACTIVE 会话创建延迟到期任务；TTL 到期后先持久化 REVOKE_PENDING，再调用远端撤销。服务重启时会为 ACTIVE 会话恢复延迟任务。
- 若到期任务无法创建，签票接口 fail-closed，不把 ticket 返回浏览器；撤销状态保留待重试。
- 新签票关闭时仍允许用已配置凭据撤销历史会话。
- 撤销与操作审计尽量放入同一数据库事务；未成功完成撤销的会话保持待处理状态。

### 时效

- 一次性 ticket：请求范围 60–300 秒；当前 v1 Manifest 报告 ticketTtlSeconds=300，最终实际 TTL 以签票响应的 expiresIn 为准。
- CRM 会话：默认 900 秒（15 分钟），配置范围 300–86400 秒；默认值与实时 Manifest 对齐，最大值遵守官方文档的 24 小时硬上限。
- 每次签票都传官方支持的 `sessionExpiresAt` 绝对截止时间，并要求响应回显相同时间；CRM 数据库保存同一时刻，Bull 延迟任务到期后再主动撤销远端会话，形成远端硬截止 + 本地撤权双保险。

## 3. 前端实现

- CRM 业务详情「协同文档」中增加「打开文档」。
- 只读用户也可打开文档；最终权限由服务端计算。
- 动态加载官方 SDK v1 loader。
- 使用 `JitWord.createEditor`、`auth.mode='embed-ticket'` 和 `auth.getEmbedTicket`。
- 使用 `ui.chrome='toolbar'`，保留编辑器工具条。
- 监听 ready、error、auth.sessionExpired、auth.userDisabled、auth.refreshRequired、permissionChanged。
- 关闭编辑器时销毁 SDK 实例，并请求撤销本次打开期间取得的所有 sessionId。
- 只在状态接口确认 ticketIssuanceEnabled 且安全配置完整时显示打开入口。

## 4. API

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/v1/documents/bindings/:id/session` | 依据当前 CRM 权限签发 ticket |
| POST | `/api/v1/documents/bindings/:id/session/:sessionId/revoke` | 当前用户关闭自己的会话 |
| GET | `/api/v1/jitword/status` | 返回公开配置状态，不返回 clientSecret |

## 5. Migration

新增 `1794562000000-M1GJitwordSessions`，依赖 M1-G1 的 `biz_document_binding`，并通过 RESTRICT 外键关联用户和文档绑定。

验证使用隔离的 `doccrm_migration_test`，不操作 `doccrm_dev`。

## 6. 自动化验证

本轮本地执行结果：

- `pnpm typecheck`：通过。
- `pnpm lint`：通过，零 warning 门禁。
- API 单元测试：47 项通过，包含 JitWord TTL 边界、远端 sessionExpiresAt 回显校验和 Bull 延迟任务调度测试。
- Web 单元/组件测试：23 项通过，其中新增打开入口、SDK 调用、一次性票据回调和关闭撤销测试。
- API 集成测试：74 项通过，使用 `doccrm_test`、Redis DB 1、隔离图名；新增会话 TTL 到期撤销和签票过程中权限撤销竞态测试。
- Migration 往返：8 个 Migration up/down/up 通过，使用 `doccrm_migration_test`。
- `pnpm build`：shared、API、Web 生产构建通过；Vite 提示主 JS chunk 约 1.65 MB（gzip 约 441 KB），仅为体积优化警告。
- `git diff --check`：通过；仅有 Git 换行符 LF/CRLF 提示。
- `pnpm jitword:preflight`：编辑器、SDK v1 loader、SDK capability manifest/schema、API manifest 均 HTTP 200；SDK manifest 验证 52 项能力；无密钥签票探测 HTTP 401 符合预期。命令退出码 2 是因为本机缺少真实三项凭据，不代表认证联调通过。

测试均使用 fake JitwordClient / fake SDK，不调用真实 JitWord ticket 或 revoke 端点。

## 7. 真实联调状态

当前 `D:\AICRM\.env`：

- `JITWORD_ENABLED=false`
- tenantKey / providerKey / clientSecret 均为空
- session TTL 使用官方 Manifest 对齐后的默认 900 秒

因此不能打开真实编辑器，也不能宣称真实跨账号协同已验证。负责人需在本机安全填写三项凭据、配置准确 origin、准备无敏感内容的测试文档，再进行只读、编辑、跨账号、刷新、关闭撤权和权限变更撤权验证。

官方演示环境不承诺可用性，不得放真实企业数据。

## 8. 后续 M1-G3

仍需 JitWord 侧确认完整契约后再开发：

- Webhook 签名原文、事件 ID、事件载荷版本和幂等策略
- 服务端指定版本正文与导出
- 段落定位、版本历史、批注/修订协同
- 真实 webhook、正文和跨账号联调

未确认契约前继续 fail-closed，不猜签名算法、不伪造正文、不接收未验签事件。
