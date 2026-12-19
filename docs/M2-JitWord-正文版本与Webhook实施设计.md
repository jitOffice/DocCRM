# DocCRM M2：JitWord 正文版本与 Webhook 实施设计

> 文档性质：实施设计稿，不代表接口已经接通、数据库已经迁移或真实联调已经通过。
>
> 当前状态：M2 BLOCKED；JitWord 保持关闭；真实联调 T01—T15 仍为 0/15。

## 1. 设计目标与边界

DocCRM 需要形成一条可审计、可恢复的文档闭环：

1. 用户在 DocCRM 中按当前业务权限打开已绑定的 JitWord 文档。
2. JitWord 完成保存并产生可识别的 revision。
3. DocCRM 通过厂商正式提供的服务端接口或正式事件契约，取得该 revision 对应的正文/文件。
4. DocCRM 对正文计算 SHA-256，保存不可覆盖的版本记录。
5. 按 docId + revisionId 解析和建立全文索引。
6. 重复、迟到、乱序事件不会重复建版本或覆盖较新版本。
7. 用户每次读取、检索和下载历史版本时，重新经过 CRM 业务权限与数据范围检查。

以下边界不变：

- 不以 SDK 的 saveStateChanged 或前端“保存成功”提示作为服务端持久化凭证。
- 不把 getContent() 当前编辑器内存内容当作独立服务端历史版本。
- 不伪造正文、revisionId、Webhook 签名或事件成功状态。
- 不以 M3 本地附件版本、合同业务修订替代 JitWord 正文版本。
- 不引入 Embedding、向量数据库或向量检索。
- 未获得厂商契约前，getRevisionContent() 与 verifyWebhook() 继续 fail-closed。
- 不在本设计阶段执行数据库迁移，不修改 .env，不启用 JitWord。

## 2. 前两个系统可复用的实现经验

| 来源 | 可以复用 | 不应直接照搬 |
|---|---|---|
| JitArchives | DOCX 原始字节回传、SHA-256、文件落盘、追加版本、数据库失败补偿、归档前版本门禁 | 其创建者归属限制；DocCRM 应按 CRM 当前用户和业务授权签票 |
| MedDoc | Host authority、当前用户 externalSubject、权限动态复核、Webhook 事件状态机、幂等、租约、重试、保存水位、撤权审计 | 医疗患者/科室权限模型；DocCRM 必须使用自己的 CRM RBAC 和数据范围 |
| DocCRM 当前代码 | biz_document_binding、biz_jitword_session、CRM/Finance 权限、数据范围、Bull 队列、local_document 解析和全文索引 | local_document 目前没有 JitWord revision 语义，不能直接将普通本地附件冒充 JitWord 版本 |

特别说明：MedDoc 过去出现的跨账号 `document permission denied`，不能单凭旧结果推断 DocCRM 当前 Host authority 方案必然失败。必须使用 DocCRM 通过同一 tenant/provider 正式创建的新文档，分别以两个真实 externalSubject 换票验证。旧文档、外部导入文档或不同 tenant 创建的文档应单独检查其归属，不能借用创建者身份绕过。

## 3. 当前已有模块与待补齐边界

### 已有

- `BusinessDocumentBindingEntity`：业务对象与 JitWord docId 关联。
- `JitwordSessionEntity`：当前用户会话、jti、权限、过期和撤权状态。
- `JitwordClient`：官方文档创建、换票、撤销；换票响应现在校验 authority、docId、origin、scopes。
- `LocalDocumentEntity` / `LocalDocumentsService`：本地 DOCX/TXT/XLSX 存储、SHA-256、版本链和 MySQL 全文索引。
- Bull 队列：本地文档解析和 JitWord 会话过期/撤权任务。

### 尚未实现或被厂商契约阻断

- 按 docId + revisionId 获取服务端正文或指定版本导出。
- 能证明某个 revision 已在 JitWord 服务端持久化的保存确认协议。
- Webhook 完整签名原文、原始字节、时间窗和合法事件 schema。
- Webhook 接收、幂等事件表、事件 Worker、失败重试和人工重放。
- JitWord revision 与 CRM 正式版本记录的映射。
- 服务端评论/批注读取、作者、定位锚点和跨版本位置稳定性。

## 4. 建议的模块边界

以下是 DocCRM 内部语义接口，不是 JitWord 官方 URL 或请求字段；实际协议必须在拿到厂商文档后映射。

| 模块 | 责任 |
|---|---|
| `JitwordClient` | 只封装官方 HTTP 接口；对未知或不完整响应拒绝，不自行拼接猜测路径 |
| `JitwordWebhookVerifier` | 接收原始字节与请求头；只按厂商正式 canonical signing input 验签 |
| `JitwordWebhookService` | 验签后校验时间窗、事件范围、幂等键，登记事件并投递队列 |
| `JitwordRevisionService` | 按 docId + revisionId 获取正文、校验来源、哈希、追加版本，不覆盖历史 |
| `JitwordRevisionStorage` | 文件临时落盘、校验、原子改名、数据库失败补偿、下载时复核哈希 |
| `JitwordRevisionIndexService` | 解析 DOCX/TXT 等正式支持格式，按版本生成块与定位，使用 MySQL 全文索引 |
| `JitwordAccessService` | 通过 binding → CRM/Finance ACL → DataScope 重新判断历史版本可见性 |

## 5. 建议的数据模型（仅设计，不执行 DDL）

### 5.1 JitwordRevisionEntity

建议作为独立的 JitWord 正式版本表，不直接把普通 `LocalDocumentEntity` 改造成远端版本表。

| 字段 | 语义 |
|---|---|
| id | CRM 内部 UUID |
| bindingId | 对应 biz_document_binding.id |
| docId | JitWord 文档 ID |
| revisionId | JitWord 官方稳定版本 ID |
| revisionSequence | 厂商若提供单调序号则保存；未提供时为空，不自行推算 |
| previousRevisionId | 厂商若提供可信前序关系则保存 |
| status | PENDING / PROCESSING / READY / FAILED |
| source | 仅允许经确认的官方服务端正文或指定版本导出来源 |
| storageKey | 私有文件存储键，不使用用户文件名拼路径 |
| format / byteSize | 文件格式和字节数 |
| sha256 | 服务端对实际保存字节计算的 SHA-256 |
| savedAt / capturedAt / indexedAt | 区分厂商保存时间、CRM 获取时间和索引完成时间 |
| createdBy | 发起或触发该版本获取的 CRM 用户；系统事件可使用系统操作者类型 |
| failureCode | 固定白名单错误码，不存原始正文、密钥或 Ticket |

建议约束：

- 唯一键：`(docId, revisionId)`，最终唯一范围需与厂商确认的 revisionId 语义一致。
- 版本记录只追加，不更新旧版本正文；恢复操作产生新 revision，不覆盖历史文件。
- 同一 revisionId 若再次取回但 SHA-256 不同，标记冲突并阻断，不静默覆盖。
- `READY` 只表示正文文件和元数据已完成服务端校验；索引状态单独记录。

### 5.2 JitwordWebhookEventEntity

建议作为事件处理账本，不能只依赖 Bull 队列自身记录。

| 字段 | 语义 |
|---|---|
| id | CRM 内部 UUID |
| providerEventId | 厂商事件 ID；唯一范围以官方定义为准 |
| tenantKey / providerKey | 租户和应用边界 |
| docId / revisionId | 事件指向的文档和版本 |
| eventType | 厂商正式事件类型 |
| providerTimestamp | 原始事件时间戳及其单位 |
| receivedAt | CRM 接收时间 |
| signatureStatus | VERIFIED / REJECTED |
| status | RECEIVED / PROCESSING / PROCESSED / IGNORED / FAILED |
| attempts / leaseUntil | Worker 认领和重试控制 |
| payloadHash | 已验签原始事件体的摘要；不把正文内容复制进事件表 |
| failureCode / processedAt | 脱敏失败原因和处理完成时间 |

建议约束：

- 事件唯一键必须按厂商确认的 eventId 作用域设计，不能自行假设全局唯一。
- 同一 eventId 重投只允许一名 Worker 执行副作用。
- 同一 docId + revisionId 即使来自不同 eventId，也不得重复创建正式版本。
- 迟到旧 revision 仍可作为历史版本保存，但不能覆盖当前版本指针。
- 事件记录与 Bull 任务分离；队列丢失后可从 RECEIVED/FAILED 状态恢复。

## 6. 保存确认与版本入库流程

### 6.1 正式流程

1. SDK 的 saveStateChanged 仅更新界面提示“编辑器报告已保存”。
2. 收到已验签且字段完整的正式保存事件，或由厂商正式服务端接口确认 revision。
3. 校验 tenantKey、providerKey、docId、revisionId 与业务绑定关系一致。
4. 事件账本幂等认领；旧事件、重复事件不重复执行。
5. Worker 使用正式服务端接口获取指定 revision 的内容或导出文件。
6. 校验返回的 docId、revisionId、格式、大小和厂商响应状态。
7. 服务端计算 SHA-256，先写临时文件，再原子落盘。
8. 数据库事务追加 JitwordRevision 记录；数据库失败时删除未引用文件，或记录可恢复任务。
9. 解析文件并建立该 revision 的全文索引。
10. 版本和索引状态分别更新；只有内容已可靠入库才能标记 READY。

### 6.2 用户可见状态

| 状态 | 用户文案 | 是否算正式版本 |
|---|---|---|
| SDK 正在保存 | 正在保存 | 否 |
| SDK 报告已保存 | 编辑器报告已保存，等待服务端确认 | 否 |
| 收到有效 revision | 正在核对文档版本 | 否 |
| 正文获取、哈希和文件落盘成功 | 文档版本已入库 | 是 |
| 索引完成 | 文档版本已入库并完成检索索引 | 是 |
| 服务端内容不可读或哈希冲突 | 版本核验失败，请联系管理员 | 否 |

不得把“SDK saved”直接显示成“CRM 已入库”。

## 7. Webhook 处理流程

拿到完整厂商契约后，才开放正式接收控制器：

1. Nest bootstrap 保留原始 HTTP body bytes；验签不能对 JSON 重新序列化后再计算。
2. 按厂商准确规定解析签名头、时间戳、密钥版本和 canonical input。
3. 验证 HMAC、时间容差和重放条件；任何缺字段、签名不匹配或超窗事件拒绝。
4. 在数据库事务中登记事件账本，使用厂商定义的唯一键防重。
5. 快速返回厂商约定的成功接收状态，避免在 HTTP 回调中执行长时间正文下载。
6. Bull Worker 认领事件，设置 lease，按 docId + revisionId 处理。
7. 成功后更新 PROCESSED；失败写固定 failureCode 并按退避策略重试。
8. 达到最大次数后进入 FAILED/人工重放状态；人工重放仍使用原 eventId 幂等保护。
9. 重复事件返回已接收/已处理结果，不重复建版本。
10. 迟到事件按厂商 revision 顺序规则处理；未确认顺序前不更新 currentRevision 指针。

当前官方公开的 HMAC-SHA256 和 `X-Webhook-Signature: t=...,v1=...` 头格式不足以完成第 2、3 步。canonical input、原始字节编码、时间戳单位/容差、密钥轮换、事件 schema 和幂等范围未确认前，不得开放控制器。

## 8. 权限、安全和审计

- 每次签票仍使用当前登录用户稳定 ID 作为 externalSubject；不借用文档创建者身份。
- 新建文档由 DocCRM 后端创建并使用 Host authority；票据响应必须确认 authority、docId、origin 和 scopes。
- 版本详情、下载、差异、搜索结果均必须回到对应 binding，重新检查 CRM/Finance 权限和 DataScope。
- 用户失去业务权限、业务对象解绑、用户停用或角色变化时，继续调用现有 JitwordSessionService 撤权流程。
- 文档正文、Ticket、clientSecret、原始签名头不得写入普通操作日志。
- 审计只记录业务对象、bindingId、docId、revisionId、哈希、操作者、动作、结果和脱敏错误码。
- AI 检索只能读取权限过滤后的 READY 版本；不能把旧版本、失败版本或无权版本混入答案证据。
- 不引入 Embedding 或向量库；沿用 DocCRM 的 MySQL FULLTEXT/ngram 方案，以真实中文业务文档验证准确率。

## 9. 恢复、差异和批注

- 历史版本差异必须基于两个已入库的正式快照，不可用模型生成的摘要冒充正文差异。
- 恢复只能调用厂商正式支持的 restoreVersion 或服务端恢复接口；恢复成功应生成新的 revision。
- 不能因某个 revision 读取失败而静默回退最新版本。
- 批注若继续由 SDK 原生侧栏提供，CRM 仍需确认服务端是否可读取评论、作者、被提及人、定位锚点和关联 revision。
- DOCX 导入可能不保留原批注、页眉页脚等结构；导入成功必须提示格式兼容边界，原文件仍需保留。

## 10. 必须向 JitWord 厂商确认的契约

### 正文与版本

1. 服务端按 docId 获取当前已保存正文的正式接口、鉴权方式、scopes 和响应 schema。
2. 服务端按 docId + revisionId 获取历史正文的正式接口；revisionId 的稳定性、唯一范围和排序规则。
3. 指定 revision 的服务端 DOCX 导出接口、字节响应、文件格式、大小限制和内容一致性保证。
4. SDK exportDocx 导出的究竟是编辑器当前缓冲区还是服务端已持久化版本；如何将其与 revisionId 对应。
5. 恢复指定历史版本的正式接口、并发条件和是否必然产生新 revision。

### Webhook

6. 完整签名 canonical input 的逐字节定义、字符编码、换行规则、摘要输出编码。
7. 时间戳单位、容忍窗口、时钟偏差和重放保护规则。
8. 完整 contentChanged、saveStateChanged、commentCreated、commentResolved 等合法事件 JSON 示例。
9. eventId 的唯一范围、revisionId 的稳定性、乱序和重复投递语义。
10. 回调成功响应、5 秒超时要求、重试次数/退避、死信和人工重放规则。
11. 密钥轮换时的 keyId/版本字段及新旧密钥并存窗口。

### 批注、权限与环境

12. 服务端评论读取/写入/解决接口、作者和 mention 字段、段落锚点及跨版本定位规则。
13. Host authority 是否只适用于同一 tenant 创建的文档；不同 externalSubject 如何按 scopes 独立获得访问。
14. Revoke 对未兑换 Ticket、已兑换 Ticket 和现有长连接的失效语义及最大时延。
15. development/test/production Profile、Origin 白名单、测试租户和独立回调地址的配置方式。

要求厂商提供 OpenAPI/JSON Schema、成功与失败响应样例、可运行 Demo 和验签测试向量。不要通过猜测接口路径或自行编造 payload 来补齐。

## 11. 如果厂商不提供服务端正文接口

可评估 JitArchives 已使用过的“浏览器导出 DOCX + 用户确认回传 CRM + 服务端 SHA-256 + CRM 追加版本”作为有边界的备选方案。

但必须明确：

- 该记录应标记为 CRM 用户导出快照，而不是已验证的 JitWord 服务端 revision。
- 只有拿到 SDK 导出行为和 revision 对应关系的正式说明，才能建立远端版本映射。
- 不能声称 Webhook 自动同步、指定历史版本服务端读取或无人工确认的自动保存闭环已经完成。
- 该备选是否满足 DocCRM 的正式需求，需要产品负责人明确接受后再实施。

## 12. 后续实施顺序

1. 向厂商取得第 10 节契约和测试环境。
2. 用独立测试租户验证 Host authority、两个不同 externalSubject、只读/编辑和 Revoke。
3. 根据正式 schema 完成 JitwordRevision / JitwordWebhookEvent 数据模型评审。
4. 单独评审并编写数据库 Migration；先在隔离测试库验证，禁止重置现有开发库。
5. 实现服务端正文 Adapter、快照持久化、哈希、追加式版本和失败补偿。
6. 实现 Webhook 原始字节验签、时间窗、防重放、事件账本和 Bull Worker。
7. 增加版本差异、恢复、评论定位和权限回归测试。
8. 通过离线单元/集成测试后，申请真实联调授权，再执行 T01—T15。

**当前停止点：** 已完成 Host authority 响应一致性校验及本地自动化回归；下一步等待厂商提供正文/版本与 Webhook 完整契约。JitWord 继续保持关闭。
