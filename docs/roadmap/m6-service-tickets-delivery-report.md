# M6 服务工单交付记录

2026-11-15。实际代码位于 OperationsModule；复用 MySQL、现有数据范围、审计、私人通知和 FalkorDB Outbox。整个项目及 M6 尚未全部完成。

## 功能与业务约束

- 工单创建、编辑、客户主档及可选联系人/合同关联；联系人和合同必须属于该客户。主客户不可在编辑接口改绑，负责人/状态不可通过普通编辑字段绕过专用操作。
- 分配、转派及受理：接收人必须启用，具备服务受理权限、未来负责人读取范围，以及当前客户/联系人/合同读取授权。转派后原负责人若失去读取范围即不能看工单、历史或附件。受理必须由当前负责人执行；主管不能冒充接收人受理。转派保留首次受理时间并要求新负责人重新受理。
- 状态：NEW/ASSIGNED → IN_PROGRESS ↔ WAITING → RESOLVED → CLOSED；解决前可等待，解决后可重新处理，关闭需明确人工确认和解决记录。等待不自动暂停时限。
- 每次修改使用 expectedVersion 与 MySQL 行锁；处理记录只追加，同工单/版本唯一，记录人员、内容、时间及操作。审计与正式业务变更在同一事务中提交。
- 私有附件支持 TXT、DOCX、XLSX、PDF、PNG、JPEG，单文件 10 MB；文件头/格式检查、UUID 私有路径、SHA-256、当前权限下载、no-store、nosniff 和附件下载响应。失败的数据库写入补偿文件；删除隐藏元数据并清理文件。附件不是 AI 文档解析的新实现，不宣称 PDF/OCR 已加入 M3 索引。
- 明确填写受理截止及处理截止；受理截止不晚于处理截止。后台沿用 Bull 通知扫描，按当前授权生成受理/处理超时通知，同期限和接收人去重。当前扫描每类 100 条，规模时效仍需 M7 验证。
- 关闭后的客户评价为**人工登记**，需确认、1–5 分、反馈凭证/来源、操作账号与时间；不伪装客户门户提交，原评价不可覆盖。
- 工作台使用当前授权范围的真实 MySQL 全量聚合：状态、未完成、两类超时、平均受理/解决耗时、评价数量与均分；无评价保留 null，按筛选条件统计，不填虚假数据。
- 图谱增加 ticket 并回源当前权限；通知跳转工单详情。客户/联系人归档及合同作废检查未关闭工单，客户公海回收检查未完成服务，避免遗留不可处理工单。

## 数据、权限和 API

Migration 15 `1794569000000-M6ServiceTickets` 新增 service_ticket、service_ticket_record、service_ticket_attachment，含业务 FK、状态/截止索引和记录版本唯一约束。开发库未执行；仅独立测试库验证。

新增 ops:ticket:read/create/update/assign/accept/close/feedback，默认 SALES、SALES_MANAGER、CUSTOMER_SUCCESS；普通人员 SELF，销售主管 DEPARTMENT。父业务数据范围仍是限制性 AND，FINANCE 不自动获得服务操作或被授予其它财务角色。管理员也不绕过业务授权。

路由 `/service/tickets`；API 前缀 `/api/v1/service/tickets`：列表/创建/详情/编辑、stats、assignees、assign、accept、state、records GET/POST、close、feedback、attachments GET/POST/DELETE、附件 download。精确 DTO 和路径以最新 OpenAPI 为准。

## 验证

8 组真实 MySQL/Redis/FalkorDB 集成通过：功能/数据权限、关联及版本、真实 PDF 字节下载与上传补偿、转派接收人、并发受理、处理关闭评价、SLA/SQL 聚合、父授权变化隐藏历史/附件/图谱/通知。后续补了附件删除路径，随完整回归再次验证。

浏览器 5 类工单流程通过，含跨账号转派、原字节下载、人工关闭评价、刷新持久化及 1440/390 布局；另有 2 类客户成功浏览器流程。没有业务 Mock、没有外部模型调用、没有执行 JitWord 真实联调。

修复了统计 SQL 复杂表达式的列名映射，以及附件下载被统一 JSON 响应拦截器包裹的问题；当前下载沿用既有本地资料的原字节响应方式。没有放宽权限来通过测试。

运行、角色矩阵与整体回归的最新状态见 development-progress.md。继续客户成功/续约、合同变更审批适配、经营 BI 和 L2C 缺口，不将本模块报告当成全项目结束。
