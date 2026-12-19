# M2 原有实现审查（2026-11-16）

执行前：D:\AICRM 工作区干净；实际分支 main，HEAD 427413fafa1ce743ac7d4df3caf11ba7927f57e2。指定 feature/m6-phase1-closeout 同样指向 427413f，764964b 是其父提交。本轮切换到既有 feature 分支，保留新增 M6 成果。未提交、推送或回退。

| 功能 | 初始状态 | 代码位置（相对 D:\AICRM） | 初始证据与限制 |
|---|---|---|---|
| SDK | 部分完成 | apps/api/src/config/jitword.config.ts；apps/web/src/components/crm/JitwordEditorDialog.vue | 固定 v1 loader；jitword.client.spec.ts、web documents.spec.ts 覆盖适配调用，未真实初始化 |
| 身份 | 部分完成 | documents/document-bindings.controller.ts、document-bindings.service.ts（均在 apps/api/src） | CurrentUser.id/displayName → externalSubject；未使用创建者替代当前用户，跨账号真实验证待做 |
| 换票 | 部分完成 | apps/api/src/jitword/jitword.client.ts、jitword-session.service.ts | POST /embed/tickets，后端 secret，host authority，Origin 白名单；成功审计已有，失败审计缺失；单元测试为替身 |
| 权限 | 部分完成 | apps/api/src/documents/document-bindings.service.ts | CRM read/update、数据范围和业务状态决定 viewer/editor；API documents.e2e-spec.ts 为既有本地替身测试，本轮尚未重跑 |
| 编辑器 | 部分完成 | apps/web/src/components/crm/JitwordEditorDialog.vue | 容器高度、加载提示已有；缺少超时恢复、原始异常脱敏，失效后未销毁 iframe |
| 协同 | 外部依赖阻断 | 同上；apps/web/src/types/jitword.d.ts | 接入 SDK，未准备真实账号凭据与测试文档；无双账号联调证据 |
| 保存 | 外部依赖阻断 | 同上 | 没有服务端持久化核验链；不能把 SDK ready/保存提示作为真实保存证据 |
| Webhook | 外部依赖阻断 | apps/api/src/jitword/jitword.client.ts verifyWebhook | 仅拒绝占位；没有 Controller、验签、事件表、幂等或异步事件处理；官方未公开 canonical input/完整事件字段 |
| 正文 | 外部依赖阻断 | 同上 getRevisionContent | 明确拒绝，不造正文；公开 embed 接口未说明服务端正文读取 API |
| 版本 | 外部依赖阻断 | 同上；SDK capability manifest | SDK listVersions/diffVersions 存在，CRM 无指定版本服务端读取与证据 |
| 批注 | 部分完成 | SDK manifest；JitwordEditorDialog.vue | 官方 SDK listComments/createComment 等存在；原 toolbar 外壳无完整侧栏；评论定位字段未公开 |
| 撤权 | 部分完成 | jitword-session.service.ts；rbac/{roles,departments,admin-users}.service.ts；crm/crm.service.ts；finance/finance.service.ts | 权限/共享/归档/解绑触发，Bull retry 与启动恢复已有；真实会话失效未验证，队列耗尽无管理重试入口 |
| 失败重试 | 部分完成 | apps/api/src/queue/queue.module.ts；jitword-session.service.ts；JitwordEditorDialog.vue | revoke/expiry 各10次指数退避；前端缺少重新连接按钮；未知 Webhook 不得套用自造协议 |

配置审查：后端 AppModule 使用 getEnvFilePaths() + Nest ConfigModule，另有 dotenv CLI 加载。进程环境优先；按启动目录 .env、../../.env、源码/编译目录推导根 .env 去重。标准 pnpm API 启动读取 apps/api/.env（若存在）再根 .env。本机只有根 .env 和 infra/docker/.env；两者都没有 JITWORD_*，未发现重复键。infra/docker/.env 属于基础设施配置，不供 API 自动读取。旧状态文档关于已配置 JitWord 行的说法已过时。

根 .env.example 已定义 ENABLED、API_BASE_URL、EDITOR_URL、SDK_CHANNEL、TENANT_KEY、PROVIDER_KEY、CLIENT_SECRET、ALLOWED_ORIGINS、TIMEOUT_MS、TICKET_TTL_SECONDS、SESSION_TTL_SECONDS。现有 .gitignore 覆盖根和 apps 下真实 .env；git ls-files 仅包含示例文件。Vite envDir 为根目录，默认仅 VITE_ 前缀注入；现有 secret 没有此前缀，未见手动 define 注入。

官方依据：已于本轮重新下载 [接入说明](https://inner.jitword.com/)、其官方示例包、[SDK manifest](https://inner.jitword.com/px-editor/iframe-sdk/manifest.json) 与 v1 loader，只读未执行示例。公开服务端换票/创建/revoke 契约可用；Webhook 只给出 HMAC-SHA256、签名头格式和事件名，没有 canonical input、完整事件示例和 eventId/revisionId 规则。SDK manifest 为 1.1.0/协议1.0/v1、52项能力；API manifest 独立标记 1.0.0，不应把两个 manifest 的版本号混为一谈。

数据库：已有 biz_document_binding、biz_jitword_session 及 migration；本轮审查未连接、迁移或修改数据库。M3 本地上传与正文索引不等于 JitWord 正文同步，不能借用为 M2 已完成证据。

初始结论：M2 BLOCKED。尚无真实密钥、双账号协同、保存持久化、Webhook、指定版本、评论定位和 revoke 的真实联调证据。
