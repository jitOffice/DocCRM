# JitWord 跨项目复用映射与迁移报告

日期：2026-11-17（Asia/Shanghai）。目标：D:\AICRM。参考：D:\e-docs、D:\MedDoc。

## 结论及验收边界

已实际读取三个项目的服务、控制器、实体/Schema、Migration、前端和测试，并实施代码迁移。没有直接替换技术栈。MySQL 仍为业务主库，FalkorDB 投影与既有 graph_outbox 不变；无 Embedding、向量库或新增依赖。

“已实现”表示源码能力及注明的离线测试成立，不代表厂商验收。源项目测试中的 vendor transport、SDK 或仓储替身不作为真实厂商、真实并发数据库或真实协同成功的证据。尤其 JitArchives 部分用例是头部字节夹具，并不能证明完整 DOCX 保真；本轮增加实际 ZIP/包部件/正文 XML/体积/危险组件校验。

保留 DocCRM 当前用户 externalSubject、Host authority、RBAC、客户/合同权限、组织团队数据范围、数据共享和撤票审计。源项目创建者身份、患者诊疗关系、档案借阅权限均未复制。

## 源码级映射

| 功能 | JitArchives 对应文件 | MedDoc 对应文件 | DocCRM 对应文件 | 实现状态 | 迁移方案 |
|---|---|---|---|---|---|
| 正文导出 | `D:\e-docs\apps\api\src\jitword\jitword.client.ts` | `D:\MedDoc\apps\api\src\modules\jitword\jitword.service.ts` | `D:\AICRM\apps\api\src\jitword\jitword.client.ts` | 原有阻断；新增当前正文导出适配，真实厂商待联调 | 改造 exportDocument / exportPersistedDocx 为 exportDocx；使用当前用户只读票据，不复制建档者身份 |
| 正文持久化 | `D:\e-docs\apps\api\src\jitword\archive-document.service.ts` | `D:\MedDoc\packages\storage\src\local-file-storage.ts` | `D:\AICRM\apps\api\src\documents\document-snapshots.service.ts` | 已有 local_document 上传存储；协同快照为新增 | 借鉴 commitVersion 文件先写、事务失败补偿；沿用 DOCUMENT_STORAGE_DIR 下独立 crm-snapshots 子目录 |
| SHA-256 | `D:\e-docs\apps\api\src\archives\file.storage.ts` | `D:\MedDoc\apps\api\src\modules\documents\server-docx-verify.ts` | `D:\AICRM\apps\api\src\documents\snapshot-content.ts` | DocCRM 原有上传哈希；新增协同正文整件及正文 XML 哈希核验 | 复用 node:crypto，无新加密依赖；保留真实 DOCX 字节 |
| 正文快照 | `D:\e-docs\apps\api\src\jitword\archive-document.service.ts` | `D:\MedDoc\apps\api\src\modules\documents\document-version.service.ts` | `D:\AICRM\apps\api\src\documents\document-snapshots.service.ts` | 新增 CRM_SNAPSHOT；不冒充 revision | 借鉴 verifyServerExportSnapshot 双服务端读取和内容核对；纯文本支持，复杂正文保守阻断 |
| 版本列表 | `D:\e-docs\apps\api\src\jitword\jitword.repositories.ts` | `D:\MedDoc\apps\api\src\modules\documents\document-version.service.ts` | `D:\AICRM\apps\api\src\documents\document-snapshots.service.ts` | 新增，原绑定列表保留 | 适配 SqliteVersionRepository.listByArchiveId / DocumentVersionService.list，使用 TypeORM |
| 版本详情 | `D:\e-docs\apps\api\src\jitword\archive-document.service.ts` | `D:\MedDoc\apps\api\src\modules\documents\document-version.service.ts` | `D:\AICRM\apps\api\src\documents\document-snapshots.service.ts` | 新增；JitArchives 主要为元数据及下载，非完整文本详情 | 适配 MedDoc detail/readSnapshot；强制哈希验证 |
| 版本差异 | `D:\e-docs\apps\api\src\jitword\archive-document.service.ts` | `D:\MedDoc\apps\api\src\modules\documents\document-version.service.ts` | `D:\AICRM\apps\api\src\documents\snapshot-content.ts` | JitArchives 未发现对应差异接口；CRM 新增文本差异 | 移植 MedDoc diffLines 有界 LCS，最大 1800 行；不声称版式或图像差异 |
| 版本恢复 | `D:\e-docs\apps\api\src\jitword\archive-document.service.ts` | `D:\MedDoc\apps\api\src\modules\documents\document-version.service.ts` | `D:\AICRM\apps\api\src\documents\document-snapshots.service.ts` | CRM 内部快照恢复新增；编辑器正文恢复未实现 | 适配追加新版本原则；不复制 MedDoc 未联调的 SDK/服务端恢复闭环 |
| 保存确认 | `D:\e-docs\apps\api\src\jitword\archive-document.service.ts` | `D:\MedDoc\apps\api\src\modules\documents\document-version.service.ts` | `D:\AICRM\apps\api\src\documents\document-snapshots.service.ts` | 新增；编辑器已保存与 CRM 入库分开 | 借鉴 syncExportVersion、verifyServerExportSnapshot；不把客户端回调作为权威证据 |
| 保存水位 | `D:\e-docs\apps\api\src\jitword\archive-document.service.ts` | `D:\MedDoc\apps\api\src\modules\documents\collab-save.service.ts` | `D:\AICRM\apps\api\src\documents\document-snapshots.service.ts` | 新增 CRM 请求水位；未实现厂商签名保存序号 | 参考 lastConfirmedSeq 的单调更新思路，另设 CRM_REQUEST_SEQUENCE，禁止伪造厂商 savedSeq |
| 事件幂等 | `D:\e-docs\apps\api\src\jitword\jitword.repositories.ts` | `D:\MedDoc\apps\api\src\modules\documents\collab-save.service.ts` | `D:\AICRM\apps\api\src\documents\document-snapshots.service.ts` | 新增，JitArchives 无完整事件 inbox | 借鉴 MedDoc eventKey 唯一约束，适配 MySQL；同键不同内容冲突 |
| 失败补偿 | `D:\e-docs\apps\api\src\jitword\archive-document.service.ts` | `D:\MedDoc\apps\api\src\modules\documents\collab-save.service.ts` | `D:\AICRM\apps\api\src\documents\document-snapshots.service.ts` | 新增保存队列可靠流程；原撤票恢复保留 | 参考 commitVersion 补偿、recoverInterruptedEvents；复用 DocCRM 已有 Bull 技术栈 |
| 批注定位 | `D:\e-docs\apps\api\src\jitword\archive-document.service.ts` | `D:\MedDoc\apps\web\src\components\jitword-qc-locator.ts` | `D:\AICRM\apps\web\src\components\crm\DocumentSnapshotsPanel.vue` | 新增 CRM 版本原文定位；原生编辑器批注同步未实现 | 参考原文核对思想，重写为快照文本 offset+quote；未移植 ProseMirror 坐标算法 |
| 批注提醒 | `D:\e-docs\apps\api\src\jitword\archive-document.service.ts` | `D:\MedDoc\apps\api\src\modules\documents\collab-presence.service.ts` | `D:\AICRM\apps\api\src\documents\document-snapshots.service.ts` | 新增 CRM 业务批注及回复提醒；原生 @提及提醒未迁移 | 借鉴 notifyCommentMentions 身份核验与通知不含正文；使用 CRM 通知 writer |
| 权限动态复核 | `D:\e-docs\apps\api\src\archives\archive-access.service.ts` | `D:\MedDoc\apps\api\src\modules\documents\document-access.service.ts` | `D:\AICRM\apps\api\src\documents\document-bindings.service.ts` | DocCRM 原有 CRM 权限完整保留，新增快照入口统一校验 | 只复用动态复核原则，不复制档案创建者或医疗权限 |
| 票据撤销 | `D:\e-docs\apps\api\src\jitword\jitword.client.ts` | `D:\MedDoc\apps\api\src\modules\jitword\jitword.service.ts` | `D:\AICRM\apps\api\src\jitword\jitword-session.service.ts` | DocCRM 已有可靠撤票；未用源项目覆盖 | 保留 issueForBinding、revokeOwnSession、processRevoke；为每个后台只读导出登记会话并 finally 撤销 |
| 审计 | `D:\e-docs\apps\api\src\audit\audit.service.ts` | `D:\MedDoc\apps\api\src\modules\audit\audit.service.ts` | `D:\AICRM\apps\api\src\documents\document-snapshots.service.ts` | DocCRM 原有审计保留，新增版本与批注审计 | 适配 OperationLogEntity，与版本/状态更新同事务 |

## 每项调用、数据与验证记录

### 正文导出

- 类/函数/接口及迁移调用：process → issueExportSession → issueForBinding → exportDocx；finally 撤销两次只读会话。
- 对照数据库表/字段：archive_documents.doc_id/external_subject；MedDoc Document.collabDocId；CRM biz_document_binding.doc_id、biz_jitword_session.actor_id/jti。
- 相关测试：J1、M1、M2、C1、C3、C4；测试编号的完整路径和真实结果见下表。未列通过的源测试不作为成熟证明。
- DocCRM 原有/缺失及迁移价值：原有阻断；新增当前正文导出适配，真实厂商待联调；改造 exportDocument / exportPersistedDocx 为 exportDocx；使用当前用户只读票据，不复制建档者身份。
- 目标文件：`D:\AICRM\apps\api\src\jitword\jitword.client.ts`，接线见 document-snapshots.controller.ts、documents.module.ts。
- 依赖/结构：无新依赖。协同快照、请求、水位及业务批注使用本轮新增四表；原会话与原本地文档表不重复建立。

### 正文持久化

- 类/函数/接口及迁移调用：process 使用 UUID 文件名、wx 写入、不覆盖；事务失败删除临时新文件；24 小时后清理无元数据孤儿件。
- 对照数据库表/字段：archive_file_versions.stored_name/file_size；DocumentVersion.snapshotUrl；CRM crm_document_snapshot.id/byte_size/sha256。
- 相关测试：J1、M1、C1、C2；测试编号的完整路径和真实结果见下表。未列通过的源测试不作为成熟证明。
- DocCRM 原有/缺失及迁移价值：已有 local_document 上传存储；协同快照为新增；借鉴 commitVersion 文件先写、事务失败补偿；沿用 DOCUMENT_STORAGE_DIR 下独立 crm-snapshots 子目录。
- 目标文件：`D:\AICRM\apps\api\src\documents\document-snapshots.service.ts`，接线见 document-snapshots.controller.ts、documents.module.ts。
- 依赖/结构：无新依赖。协同快照、请求、水位及业务批注使用本轮新增四表；原会话与原本地文档表不重复建立。

### SHA-256

- 类/函数/接口及迁移调用：sha256、inspectSnapshot；read 对长度和整文件哈希复验，不一致拒绝详情、比较和恢复。
- 对照数据库表/字段：archive_file_versions.sha256；DocumentVersion.contentHash/快照 serverDocxSha256；CRM crm_document_snapshot.sha256/byte_size；local_document.sha256 保留。
- 相关测试：J1、M1、C1；测试编号的完整路径和真实结果见下表。未列通过的源测试不作为成熟证明。
- DocCRM 原有/缺失及迁移价值：DocCRM 原有上传哈希；新增协同正文整件及正文 XML 哈希核验；复用 node:crypto，无新加密依赖；保留真实 DOCX 字节。
- 目标文件：`D:\AICRM\apps\api\src\documents\snapshot-content.ts`，接线见 document-snapshots.controller.ts、documents.module.ts。
- 依赖/结构：无新依赖。协同快照、请求、水位及业务批注使用本轮新增四表；原会话与原本地文档表不重复建立。

### 正文快照

- 类/函数/接口及迁移调用：两次新只读会话各导出一次；核对 expectedText 与服务端正文，正文 XML 稳定后落盘。vendorRevision 恒为 null。
- 对照数据库表/字段：archive_file_versions.version_no；DocumentVersion.version/source/collabSeq；CRM crm_document_snapshot.version/source/request_id。
- 相关测试：J1、M1、C1、C2；测试编号的完整路径和真实结果见下表。未列通过的源测试不作为成熟证明。
- DocCRM 原有/缺失及迁移价值：新增 CRM_SNAPSHOT；不冒充 revision；借鉴 verifyServerExportSnapshot 双服务端读取和内容核对；纯文本支持，复杂正文保守阻断。
- 目标文件：`D:\AICRM\apps\api\src\documents\document-snapshots.service.ts`，接线见 document-snapshots.controller.ts、documents.module.ts。
- 依赖/结构：无新依赖。协同快照、请求、水位及业务批注使用本轮新增四表；原会话与原本地文档表不重复建立。

### 版本列表

- 类/函数/接口及迁移调用：list 最多返回 100 项，标明 current、kind 和 vendorRevision。
- 对照数据库表/字段：archive_file_versions.version_no/created_by；DocumentVersion.version/createdBy；CRM snapshot.version/created_by/created_by_name/created_at，state.current_version。
- 相关测试：J1、M1、C1、C2、C6、C8；测试编号的完整路径和真实结果见下表。未列通过的源测试不作为成熟证明。
- DocCRM 原有/缺失及迁移价值：新增，原绑定列表保留；适配 SqliteVersionRepository.listByArchiveId / DocumentVersionService.list，使用 TypeORM。
- 目标文件：`D:\AICRM\apps\api\src\documents\document-snapshots.service.ts`，接线见 document-snapshots.controller.ts、documents.module.ts。
- 依赖/结构：无新依赖。协同快照、请求、水位及业务批注使用本轮新增四表；原会话与原本地文档表不重复建立。

### 版本详情

- 类/函数/接口及迁移调用：detail → read → inspectSnapshot，返回版本正文文本并审计；不返回存储绝对路径。
- 对照数据库表/字段：archive_file_versions.id/stored_name；DocumentVersion.snapshotUrl/contentHash；CRM snapshot.id/sha256/byte_size。
- 相关测试：M1、C1、C2、C6、C8；测试编号的完整路径和真实结果见下表。未列通过的源测试不作为成熟证明。
- DocCRM 原有/缺失及迁移价值：新增；JitArchives 主要为元数据及下载，非完整文本详情；适配 MedDoc detail/readSnapshot；强制哈希验证。
- 目标文件：`D:\AICRM\apps\api\src\documents\document-snapshots.service.ts`，接线见 document-snapshots.controller.ts、documents.module.ts。
- 依赖/结构：无新依赖。协同快照、请求、水位及业务批注使用本轮新增四表；原会话与原本地文档表不重复建立。

### 版本差异

- 类/函数/接口及迁移调用：DocumentSnapshotsService.diff 调用 diffLines；返回 scope=TEXT_ONLY，写 compared 审计。
- 对照数据库表/字段：JitArchives 无独立 diff 表；MedDoc DocumentVersion；CRM snapshot 两个 id、binding_id 约束相同业务文档。
- 相关测试：M1、C1、C2、C6、C8；测试编号的完整路径和真实结果见下表。未列通过的源测试不作为成熟证明。
- DocCRM 原有/缺失及迁移价值：JitArchives 未发现对应差异接口；CRM 新增文本差异；移植 MedDoc diffLines 有界 LCS，最大 1800 行；不声称版式或图像差异。
- 目标文件：`D:\AICRM\apps\api\src\documents\snapshot-content.ts`，接线见 document-snapshots.controller.ts、documents.module.ts。
- 依赖/结构：无新依赖。协同快照、请求、水位及业务批注使用本轮新增四表；原会话与原本地文档表不重复建立。

### 版本恢复

- 类/函数/接口及迁移调用：restore 校验 expectedCurrentVersion 和历史 SHA，复制为新 UUID/新版本；editorRestored=false，明确不改变在线正文。
- 对照数据库表/字段：JitArchives 版本留存无对应恢复任务；MedDoc DocumentRestoreTask.status/baseSeq/resultVersion；CRM snapshot.restored_from/source，state.current_version/requested_seq。
- 相关测试：M1、C1、C2、C6、C8；测试编号的完整路径和真实结果见下表。未列通过的源测试不作为成熟证明。
- DocCRM 原有/缺失及迁移价值：CRM 内部快照恢复新增；编辑器正文恢复未实现；适配追加新版本原则；不复制 MedDoc 未联调的 SDK/服务端恢复闭环。
- 目标文件：`D:\AICRM\apps\api\src\documents\document-snapshots.service.ts`，接线见 document-snapshots.controller.ts、documents.module.ts。
- 依赖/结构：无新依赖。协同快照、请求、水位及业务批注使用本轮新增四表；原会话与原本地文档表不重复建立。

### 保存确认

- 类/函数/接口及迁移调用：PENDING→PROCESSING→PERSISTED / FAILED / SUPERSEDED；只在字节、正文、权限与事务均成功后报告 bodyPersisted。
- 对照数据库表/字段：archive_documents.edit_state/last_saved_at；MedDoc DocumentCollabState.lastConfirmedSeq；CRM save_request.status/version，snapshot.request_id。
- 相关测试：J1、M1、C1、C2、C7；测试编号的完整路径和真实结果见下表。未列通过的源测试不作为成熟证明。
- DocCRM 原有/缺失及迁移价值：新增；编辑器已保存与 CRM 入库分开；借鉴 syncExportVersion、verifyServerExportSnapshot；不把客户端回调作为权威证据。
- 目标文件：`D:\AICRM\apps\api\src\documents\document-snapshots.service.ts`，接线见 document-snapshots.controller.ts、documents.module.ts。
- 依赖/结构：无新依赖。协同快照、请求、水位及业务批注使用本轮新增四表；原会话与原本地文档表不重复建立。

### 保存水位

- 类/函数/接口及迁移调用：锁定 binding 分配 seq，旧 seq 不提交；返回 vendorSaveSeq=null；恢复递增请求水位作废旧任务。
- 对照数据库表/字段：JitArchives 只有 last_saved_at；MedDoc DocumentCollabState.lastConfirmedSeq；CRM state.requested_seq/persisted_seq、request.seq。
- 相关测试：M4 未运行；C1、C2 通过；测试编号的完整路径和真实结果见下表。未列通过的源测试不作为成熟证明。
- DocCRM 原有/缺失及迁移价值：新增 CRM 请求水位；未实现厂商签名保存序号；参考 lastConfirmedSeq 的单调更新思路，另设 CRM_REQUEST_SEQUENCE，禁止伪造厂商 savedSeq。
- 目标文件：`D:\AICRM\apps\api\src\documents\document-snapshots.service.ts`，接线见 document-snapshots.controller.ts、documents.module.ts。
- 依赖/结构：无新依赖。协同快照、请求、水位及业务批注使用本轮新增四表；原会话与原本地文档表不重复建立。

### 事件幂等

- 类/函数/接口及迁移调用：重复 eventKey 返回同请求；同一已验证 Word XML 不重复建版；租约令牌隔离过期 Worker。
- 对照数据库表/字段：MedDoc CollabServerEvent.eventKey/seq；CRM request 唯一(binding_id,event_key)/(binding_id,seq)，snapshot.request_id 唯一。
- 相关测试：M4 未运行；C1、C2 通过；测试编号的完整路径和真实结果见下表。未列通过的源测试不作为成熟证明。
- DocCRM 原有/缺失及迁移价值：新增，JitArchives 无完整事件 inbox；借鉴 MedDoc eventKey 唯一约束，适配 MySQL；同键不同内容冲突。
- 目标文件：`D:\AICRM\apps\api\src\documents\document-snapshots.service.ts`，接线见 document-snapshots.controller.ts、documents.module.ts。
- 依赖/结构：无新依赖。协同快照、请求、水位及业务批注使用本轮新增四表；原会话与原本地文档表不重复建立。

### 失败补偿

- 类/函数/接口及迁移调用：MySQL 请求作 durable outbox；独立快照队列；最多 5 次自动尝试、指数退避、定期重新入队、手动重试；失败审计与文件清理。
- 对照数据库表/字段：MedDoc CollabServerEvent.attemptCount/processingOwner/leaseExpiresAt；CRM request.status/attempts/lease_token/updated_at，snapshot.id。
- 相关测试：J1、M1、C1、C2 通过；M4 未运行；测试编号的完整路径和真实结果见下表。未列通过的源测试不作为成熟证明。
- DocCRM 原有/缺失及迁移价值：新增保存队列可靠流程；原撤票恢复保留；参考 commitVersion 补偿、recoverInterruptedEvents；复用 DocCRM 已有 Bull 技术栈。
- 目标文件：`D:\AICRM\apps\api\src\documents\document-snapshots.service.ts`，接线见 document-snapshots.controller.ts、documents.module.ts。
- 依赖/结构：无新依赖。协同快照、请求、水位及业务批注使用本轮新增四表；原会话与原本地文档表不重复建立。

### 批注定位

- 类/函数/接口及迁移调用：comment 服务端确认所选文字与版本文本相同；locate 再验引用后高亮。定位到历史快照，不伪称定位当前编辑器。
- 对照数据库表/字段：源原生批注属于 JitWord，MedDoc 无本地完整批注表；CRM comment.snapshot_id/start_offset/quote。
- 相关测试：M5 未运行；C1、C2、C6、C8 通过；测试编号的完整路径和真实结果见下表。未列通过的源测试不作为成熟证明。
- DocCRM 原有/缺失及迁移价值：新增 CRM 版本原文定位；原生编辑器批注同步未实现；参考原文核对思想，重写为快照文本 offset+quote；未移植 ProseMirror 坐标算法。
- 目标文件：`D:\AICRM\apps\web\src\components\crm\DocumentSnapshotsPanel.vue`，接线见 document-snapshots.controller.ts、documents.module.ts。
- 依赖/结构：无新依赖。协同快照、请求、水位及业务批注使用本轮新增四表；原会话与原本地文档表不重复建立。

### 批注提醒

- 类/函数/接口及迁移调用：只提醒文档关联创建人/被回复作者；先动态复核接收人权限；标题不含正文或批注内容，沿用通知访问范围。
- 对照数据库表/字段：MedDoc CollabPresence.reportedById/lastSeenAt、Notification；CRM comment.parent_id/created_by，sys_notification.recipient_id/event_key/resource_code/resource_id。
- 相关测试：M3、C1、C2、C6、C8；真实消息中心端到端未执行；测试编号的完整路径和真实结果见下表。未列通过的源测试不作为成熟证明。
- DocCRM 原有/缺失及迁移价值：新增 CRM 业务批注及回复提醒；原生 @提及提醒未迁移；借鉴 notifyCommentMentions 身份核验与通知不含正文；使用 CRM 通知 writer。
- 目标文件：`D:\AICRM\apps\api\src\documents\document-snapshots.service.ts`，接线见 document-snapshots.controller.ts、documents.module.ts。
- 依赖/结构：无新依赖。协同快照、请求、水位及业务批注使用本轮新增四表；原会话与原本地文档表不重复建立。

### 权限动态复核

- 类/函数/接口及迁移调用：authorizeSnapshot 在请求、Worker、提交、读取、比较、恢复和批注时检查；合同走 FinanceService.get，客户/商机/线索走 CrmService.get。
- 对照数据库表/字段：源 archive/users；MedDoc Document.ownerId/deptId/patientId；CRM sys_user.status、RBAC/组织/团队/共享范围、binding.business_type/business_id/status。
- 相关测试：M2、M3、C1、C2、C3、C4、C5；测试编号的完整路径和真实结果见下表。未列通过的源测试不作为成熟证明。
- DocCRM 原有/缺失及迁移价值：DocCRM 原有 CRM 权限完整保留，新增快照入口统一校验；只复用动态复核原则，不复制档案创建者或医疗权限。
- 目标文件：`D:\AICRM\apps\api\src\documents\document-bindings.service.ts`，接线见 document-snapshots.controller.ts、documents.module.ts。
- 依赖/结构：无新依赖。协同快照、请求、水位及业务批注使用本轮新增四表；原会话与原本地文档表不重复建立。

### 票据撤销

- 类/函数/接口及迁移调用：票据 externalSubject 使用当前 userId；host authority 维持；快照队列异常不会吞掉 REVOKE_PENDING，原 jitword 队列独立处理。
- 对照数据库表/字段：CRM biz_jitword_session.actor_id/jti/status/revoke_attempts/revoke_reason/expires_at；源无同等可直接替换的 CRM 会话表。
- 相关测试：C1、C3、C4、C5；M2 为签票约束测试；测试编号的完整路径和真实结果见下表。未列通过的源测试不作为成熟证明。
- DocCRM 原有/缺失及迁移价值：DocCRM 已有可靠撤票；未用源项目覆盖；保留 issueForBinding、revokeOwnSession、processRevoke；为每个后台只读导出登记会话并 finally 撤销。
- 目标文件：`D:\AICRM\apps\api\src\jitword\jitword-session.service.ts`，接线见 document-snapshots.controller.ts、documents.module.ts。
- 依赖/结构：无新依赖。协同快照、请求、水位及业务批注使用本轮新增四表；原会话与原本地文档表不重复建立。

### 审计

- 类/函数/接口及迁移调用：记录 requested/created/unchanged/viewed/compared/restored/commented/retried/failed；失败 result=FAILURE；不记录票据、令牌、正文或密钥。
- 对照数据库表/字段：源 audit_logs；MedDoc AuditLog；CRM sys_operation_log.user_id/action/resource_type/resource_id/result/metadata。
- 相关测试：J1、M1、C1、C2、C4；测试编号的完整路径和真实结果见下表。未列通过的源测试不作为成熟证明。
- DocCRM 原有/缺失及迁移价值：DocCRM 原有审计保留，新增版本与批注审计；适配 OperationLogEntity，与版本/状态更新同事务。
- 目标文件：`D:\AICRM\apps\api\src\documents\document-snapshots.service.ts`，接线见 document-snapshots.controller.ts、documents.module.ts。
- 依赖/结构：无新依赖。协同快照、请求、水位及业务批注使用本轮新增四表；原会话与原本地文档表不重复建立。

## 测试证据索引

| 编号 | 测试文件真实路径 | 本轮结果及限制 |
|---|---|---|
| J1 | `D:\e-docs\apps\api\test\jitword.e2e.test.mjs` | J1+J2 共 38 项通过；隔离重编译、只用测试 SQLite/文件和注入厂商替身 |
| J2 | `D:\e-docs\apps\api\test\jitword-origin.test.mjs` | J1+J2 共 38 项通过；隔离重编译、只用测试 SQLite/文件和注入厂商替身 |
| M1 | `D:\MedDoc\apps\api\tests\document-version.service.spec.ts` | 30 项通过；临时文件+内存仓储/厂商替身 |
| M2 | `D:\MedDoc\apps\api\tests\jitword.service.spec.ts` | 24 项通过；transport 替身，非真实导出联调 |
| M3 | `D:\MedDoc\apps\api\tests\collab-presence.service.spec.ts` | 10 项通过；presence/提醒替身 |
| M4 | `D:\MedDoc\apps\api\tests\collab-save.service.spec.ts` | 未执行；只读源码和调用关系，不能标记成熟验收 |
| M5 | `D:\MedDoc\apps\web\tests\jitword-qc-locator.spec.ts` | 未执行；只读源码和调用关系，不能标记成熟验收 |
| C1 | `D:\AICRM\apps\api\src\documents\document-snapshots.spec.ts` | 合计 24 项通过；真实文件/解析，仓储和厂商为离线替身 |
| C2 | `D:\AICRM\apps\api\test\m2-snapshots-offline.e2e-spec.ts` | 合计 24 项通过；真实文件/解析，仓储和厂商为离线替身 |
| C3 | `D:\AICRM\apps\api\src\documents\document-bindings-m2.spec.ts` | 属于相关 API 单元回归 49 项，全通过 |
| C4 | `D:\AICRM\apps\api\test\m2-jitword-offline.e2e-spec.ts` | 12 项通过；真实 JWT/Nest HTTP，基础设施替身 |
| C5 | `D:\AICRM\apps\api\src\jitword\jitword-session.service.spec.ts` | 属于相关 API 单元回归 49 项，全通过 |
| C6 | `D:\AICRM\apps\web\src\__tests__\document-snapshots.spec.ts` | 属于前端相关 19 项，全通过；SDK/请求替身 |
| C7 | `D:\AICRM\apps\web\src\__tests__\jitword-editor.spec.ts` | 属于前端相关 19 项，全通过；SDK/请求替身 |
| C8 | `D:\AICRM\scripts\browser-snapshots-offline.mjs` | 本机 Edge 无头离线组件浏览器 7 项交互通过；不连接真实业务库或厂商 |

## 补充盘点

- DocCRM：`D:\AICRM\apps\api\src\documents\local-document.entity.ts` 已有 local_document/root_id/previous_version_id/version/sha256 与 document_chunk 全文索引；`D:\AICRM\apps\api\src\documents\local-documents.service.ts` 已有上传、文件持久化、索引解析、重试和范围过滤。本轮不覆盖其版本链。协同快照没有自动导入该全文索引，属于后续可选集成。
- DocCRM：`D:\AICRM\apps\api\src\graph\graph-outbox.subscriber.ts` 与 graph-outbox.entity.ts 是业务图谱投影 Outbox；保存请求使用独立 MySQL 请求表，不把快照正文写入图数据库。
- DocCRM：`D:\AICRM\apps\api\src\queue\queue.module.ts` 已有 system/jitword 队列；新增 crm-document-snapshots 队列，不让快照异常占用撤票处理。
- DocCRM：`D:\AICRM\apps\api\src\rbac\roles.service.ts`、admin-users.service.ts、departments.service.ts，以及 crm.service.ts/finance.service.ts，已有角色、组织、业务状态/归属变化撤票触发；本轮保留。
- DocCRM：`D:\AICRM\packages\shared\src\index.ts`、crm.ts、finance.ts 为既有公共业务契约。新增快照契约暂在 API DTO 与前端服务中显式定义，没有改变既有共享契约。
- JitArchives：`D:\e-docs\apps\api\src\db\database.ts` 定义档案与文件版本结构；jitword.repositories.ts 使用 SQLite 事务分配版本；`D:\e-docs\apps\api\src\search\content-keyword-search.service.ts`、unified-search.service.ts 为关键词/全文检索。未迁移其 SQLite、检索引擎或借阅 ACL。
- MedDoc：`D:\MedDoc\apps\api\prisma\schema.prisma` 实际有 DocumentVersion、DocumentRestoreTask、DocumentCollabState、CollabServerEvent、CollabObservation、CollabPresence；不是仅前端展示。documents.controller.ts 调用版本、保存、presence 服务；JitWordEditor.vue 调 SDK 获取/写入/批注接口，jitword-qc-locator.ts 做坐标映射。版本与恢复测试使用服务端 DOCX 替身，不代表本轮跨系统真机验收。
- MedDoc collab-save.service.ts 的多字段宽松解析及签名方式未被复制。未确认真实厂商签名协议时，DocCRM 不开放 Webhook 接收路由，只保留 VerifiedSaveWebhookAdapter 接口。

## 新数据库结构与安全

Migration：`D:\AICRM\apps\api\src\database\migrations\1794574000000-M2DocumentSnapshots.ts`。只新增四表，不执行、不重置、不删除现有数据。

| 新表 | 关键字段/约束 |
|---|---|
| crm_document_save_state | binding_id 主键/外键，requested_seq/persisted_seq/current_version |
| crm_document_save_request | binding_id、event_key 唯一；binding_id、seq 唯一；status/updated_at 恢复索引；actor_id 外键；lease_token 隔离失效 Worker |
| crm_document_snapshot | binding_id、version 唯一；request_id 唯一/外键；binding_id/created_by 外键；sha256/byte_size/source/restored_from |
| crm_document_comment | snapshot_id、parent_id、binding_id、created_by 外键；文档/版本/时间索引；quote/start_offset 固定原文 |

客户、合同、商机通过既有 biz_document_binding.business_type/business_id 与快照绑定外键关联。既有业务关联为多态结构，不能虚构一个指向四种表的 SQL 外键；服务层始终调用对应 CRM/Finance 授权读取并验证父记录。普通编辑没有更新/删除历史快照或覆盖文件的入口。

未修改 .env，未主动打开密钥文件或输出真实密钥；未调用真实厂商接口；未执行开发数据库 Migration；未运行 Git reset/clean/checkout、提交、推送或合并。开始时 git status 为干净；所有后续修改均由本轮新增或追加，并使用内容哈希检查避免覆盖同时修改的文件。

## 未完成与厂商边界

真实厂商导出、跨账号编辑/只读/撤权、原生 revision、签名 Webhook、复杂 DOCX 无损核验、在线编辑器恢复及原生批注同步仍未验收或未实现。协作者仍用现有编辑器事件提示，未新增可信服务端在线名单或 @提及选择器。完整 14 步真实浏览器验收未执行。独立 MySQL Migration 验证尚未执行，不能将静态 SQL 检查或内存仓储测试当成通过。详见另外三份交付文档。
