# M1-G1：业务文档关联基础交付记录

交付日期：2026-11-15（Asia/Shanghai）
当前分支：`feature/m1-g-jitword-document-foundation`
当前提交基线：`109e530086d1bf944b7f9ca27aa62d82dcf56e4d`
状态：工作区未提交、未推送；未切换分支、未 reset。

## 1. 本阶段目标与 PRD 对应

PRD 将 JitWord iframe-SDK v1 作为 CRM 协同文档接入层，要求服务端持有 clientSecret、使用一次性短时 ticket、采用 `permission.authority=host`，并由 CRM 业务权限决定用户对文档的访问能力。

M1-G1 先建立 CRM 业务记录与已有 JitWord 文档的安全关联。它不等同于真实编辑器接通，不创建远端文档、不发放 ticket、不读取正文、不接收未完成验签契约的 Webhook。

## 2. 已实现功能

- 支持线索、客户、商机、合同四类业务对象。
- 一个业务对象可关联多份文档；同一个 JitWord `docId` 全局唯一。
- 保存文档名称、类别、说明、创建人、关联时间和状态。
- 支持绑定已有文档、编辑 CRM 展示信息、解除关联。
- `docId` 创建后不可修改；解除关联将记录归档，不物理删除关联历史，也不删除 JitWord 端文档。
- 更新接口使用 `expectedUpdatedAt` 乐观锁。
- 前端在业务详情“协同文档”页签显示关联列表；无更新权限用户只读，有更新权限用户可绑定、编辑元数据和解除关联。
- 页面明确提示当前只维护 CRM 关联，不会创建远端文档或启动编辑器。

## 3. 数据库与 Migration

新增表：`biz_document_binding`。

字段包括：
- `business_type`、`business_id`
- `doc_id`、`name`、`category`、`description`
- `status`、`created_by`、`archived_by`、`archived_at`
- `created_at`、`updated_at`

索引和约束：
- `doc_id` 全局唯一。
- 业务类型、业务 ID、状态和创建时间联合索引。
- 创建人与解除人外键均使用 RESTRICT，避免审计引用被级联删除。

Migration：`1794561000000-M1GDocumentBindings`。

PRD 中提及的文档模板 ID 与用户级权限不作为本阶段可手工维护的静态授权字段：模板关联需与实际 JitWord 模板接口确认；访问权限应在签票时依据当前 CRM 权限动态计算，避免保存过期或绕过 CRM 的授权。后续 M1-G2/M1-G3 再落实对应能力。

## 4. API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/v1/documents/bindings?businessType=&businessId=` | 查询业务对象当前有效文档关联 |
| POST | `/api/v1/documents/bindings` | 绑定已有 JitWord 文档 |
| PATCH | `/api/v1/documents/bindings/:id` | 更新名称、类别、说明，使用乐观锁 |
| POST | `/api/v1/documents/bindings/:id/archive` | 解除关联并保留历史 |

## 5. 权限与审计

- 查询先通过现有 CRM/Finance 服务读取父业务记录，继承父记录的功能权限与数据范围。
- 创建、修改、解除关联要求对应业务对象的 `crm:<type>:update` 权限及 update 数据范围。
- 合同读取复用 FinanceService，继续执行合同与关联客户的双重可见性校验。
- 服务端重新计算权限，不信任前端 `canManage` 标记。
- 创建、更新、解除关联在数据库事务内写入既有 `sys_operation_log`。
- 任何无权读取父业务记录的用户都不能通过直接调用文档关联 API 获取或创建映射。

## 6. JitWord 当前状态与密钥配置

真实 JitWord 接入仍关闭：
- `ticketIssuanceEnabled=false`
- `liveIntegrationVerified=false`
- 没有公开签票接口。
- 没有在前端暴露 clientSecret。
- 未修改真实 `.env`，没有读取或输出任何真实密钥。

实际配置名以 `.env.example` 和 `jitword.config.ts` 为准：
- `JITWORD_TENANT_KEY`
- `JITWORD_PROVIDER_KEY`
- `JITWORD_CLIENT_SECRET`
- `JITWORD_ENABLED=true`（仅在 M1-G2 准备好服务端会话闭环并安排真实联调时启用）

密钥只放在 `D:\AICRM\.env` 的后端环境中，不放聊天、不放前端、不提交 Git。M1-G2 进入真实联调前再由项目负责人自行填写，不提前开启签票。

## 7. 验证结果

| 检查 | 结果 |
|---|---|
| `pnpm typecheck` | 通过 |
| `pnpm lint` | 通过，零 warning 门禁 |
| `pnpm test` | API 44 项、Web 21 项通过（Web 新增编辑元数据组件测试） |
| `pnpm test:integration` | 72 项通过；使用 `doccrm_test`、Redis DB 1、隔离图名 |
| `pnpm verify:migrations` | 7 个 Migration up → 全部 down → 7 个 Migration up，通过；只使用 `doccrm_migration_test` |
| `pnpm build` | shared/API/Web 构建通过；Vite 提示主 chunk 约 1.65 MB，gzip 约 441 KB，属于体积优化提示，不是构建失败 |
| `git diff --check` | 通过 |

集成测试覆盖关联创建、查询、更新、乐观锁冲突、解除关联、docId 重复、数据范围隔离和非法字符。单元/组件测试覆盖状态提示、只读角色隐藏写操作、编辑关联信息。

## 8. 数据库保护

- 开发库 `doccrm_dev` 未执行 M1-G Migration。
- 未对开发库执行 rollback、reset、drop、seed 或测试写入。
- 集成测试仅使用独立 `doccrm_test`。
- Migration 往返验证仅使用独立 `doccrm_migration_test`。
- 未删除任何容器、数据卷或数据库。

## 9. 文件变更

新增：
- `apps/api/src/documents/business-document-binding.entity.ts`
- `apps/api/src/documents/document-bindings.dto.ts`
- `apps/api/src/documents/document-bindings.service.ts`
- `apps/api/src/documents/document-bindings.controller.ts`
- `apps/api/src/documents/documents.module.ts`
- `apps/api/src/database/migrations/1794561000000-M1GDocumentBindings.ts`
- `apps/api/test/documents.e2e-spec.ts`
- `apps/web/src/services/documents.ts`
- `apps/web/src/components/crm/DocumentBindingsPanel.vue`
- `apps/web/src/__tests__/documents.spec.ts`
- `docs/m1-g1-document-bindings.md`

修改：
- `apps/api/src/app.module.ts`
- `apps/api/src/database/data-source.ts`
- `apps/api/src/database/verify-migrations.ts`
- `apps/api/test/test-app.ts`
- `apps/api/src/jitword/jitword.client.ts`
- `apps/api/src/jitword/jitword.client.spec.ts`
- `apps/web/src/views/crm/BusinessView.vue`
- `apps/web/src/views/finance/FinanceView.vue`
- `apps/web/src/components/crm/DocumentBindingsPanel.vue`
- `apps/web/src/__tests__/documents.spec.ts`

## 10. M1-G2 前置与范围建议

M1-G2 的重点不是简单把密钥放进 `.env`，而是建立真正可撤销的授权会话：
1. 为每次 ticket 的 `jti` 建立服务端会话记录，绑定当前用户、docId、业务对象、权限快照、来源和过期时间。
2. 签票前重新读取父业务记录并计算当前用户 read/update 权限；无权时 fail-closed。
3. 只在事务中持久化已成功签发的会话；ticket 仅返回浏览器，不写日志、不保存明文。
4. 权限被撤销、用户停用、业务记录转移/归档、文档解除关联时，主动调用 JitWord revoke。
5. revoke 失败时记录待重试任务，使用 Bull 幂等重试；在撤权状态确认前拒绝再次签票。
6. 加入当前用户的会话列表、会话终止审计和短 TTL 续期策略。
7. 通过真实凭据验证只读、可编辑、跨账号、撤权、过期、失败补偿和重复请求。

M1-G2 进入真实联调前，需负责人提供 JitWord 的服务端三项配置，并安排一份非真实敏感内容的测试文档。Webhook 完整签名原文、事件 ID/版本载荷，以及服务端指定版本正文/导出/段落定位契约仍需 JitWord 侧确认；不能猜测接口或签名算法。
