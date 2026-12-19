# L2C 业务关系与事件

2026-11-16。沿用 CRM、Finance、Operations 与原审计表，没有第二套客户、审批或生命周期写事件引擎。

| 链路 | 持久关联 |
| --- | --- |
| 线索→客户/联系人/商机 | convertedCustomerId/convertedContactId/convertedOpportunityId、转换人/时间；商机 sourceLeadId 保留来源 |
| 商机→报价 | quote.opportunityId/customerId |
| 报价→合同 | contract.quoteId/quoteRevisionId/opportunityId；原报价行锁下防重复创建或编辑关联非作废合同，排除当前合同自身；审批/签署也复核历史重复 |
| 合同→回款 | payment_plan.contractId/contractRevisionId；receipt.contractId/planId/idempotencyKey |
| 合同→交付 | delivery_project.contractId；只接受真实已签署合同 |
| 交付→工单 | 新增 service_ticket.deliveryId；须与其 contractId 一致，并检查授权交付 |
| 工单→客户成功 | 新增 customer_success_plan.ticketId；客户及非空原合同必须一致；所有引用计划使工单客户/合同/交付父关系冻结，父工单权限继续回源 |
| 客户成功→续约/增购 | kind、原 contractId、opportunityId、outcomeContractId；续约意向可暂缺原合同，但执行/达成须补齐；原合同状态及结果多计划归属未确认，执行/达成明确阻断 |

客户详情增加“全生命周期”，从当前客户查询授权线索、主档、联系人、商机、跟进、报价、合同及版本入口、应收、回款、交付、工单和客户成功计划；关联原合同/达成合同/交付/服务可跳转。每类每页 100 条并展示真实总量，可在生命周期面板分页读取全部授权记录；审计事件最近 200 条，明示边界。

事件直接投影已有操作审计记录，保留来源类型/ID、操作人、时间、动作与摘要；合同变更审计以原合同为资源并包含 amendmentId/审批 ID/前后快照。回款审计沿用 payment 资源类型；后端在当前回款/计划授权下辨识真实 receipt 或 payment plan，返回标准 target.businessType/recordId/receiptId/planId。回款事件 recordId 为有效计划 ID，receiptId 保留真实凭证；冲销事件仍可追溯。计划缺失或权限失效时不生成无效目标。前端仅使用 target 打开现有 Finance 计划详情，不再从当前页回款反查计划。不为一个操作重复写第二份事件；不输出隐藏业务的审计元数据。

转换、回款登记、客户成功建任务/商机沿用原锁与幂等机制；新合同报价关联防重复，变更应用幂等，改派依靠版本防重复。没有真实业务资料时不自动生成后续业务。关联字段为可选，历史记录不猜测或自动回填。

## 第三轮关系保护与修复

客户跟进汇总直接 customerId、当前授权商机 opportunityId、已转换为该客户且有权读取的原线索 leadId。单条 activity 通过 OR 查询只出现一次，按 createdAt DESC / id ASC 稳定分页；未转换及未授权父对象不带入客户详情。原始跟进不改写、不复制。

工单更新锁定工单后锁定所有引用计划（含软删除历史引用）；已有引用时拒绝改变 contractId/deliveryId，customerId 不属于编辑 DTO。计划写入先按稳定顺序锁原/新工单，再锁计划并检查版本，防止并发创建引用与工单改绑错位。正常计划编辑先应用 DTO 再验证最终关系，避免旧不一致值永久阻断修复。

GET /customer-success/plans/:id/link-issues 提供当前可授权识别的异常；POST :id/repair-links 只接收 expectedVersion/reason，在事务中按工单真实 customerId/contractId 修正计划，不接受任意目标父 ID。同时要求计划 read/update 和工单 read/update；保留其他关联的客户一致性，冲突回滚。工单审计记录实际 before/after customerId/contractId/deliveryId；计划修复记录实际 before/after customerId/contractId/ticketId 以及当前工单 deliveryId，闭合历史依据。已关闭计划不改变状态。没有实现全业务整体改绑，父关系仍按冻结策略处理。

前端工单选交付、成功计划选工单使用服务端搜索和分页。交付按 contractId、工单按 customerId/contractId（或 withoutContract=true）先过滤，后分页；不再取前 100 条后前端过滤。客户/合同改变时清空失效选择。

续约两项规则经用户确认尚未确定，继续阻断 IN_PROGRESS/AT_RISK、生成任务/商机及 WON；普通 UPSELL/RETENTION 沿用原约束。同一结果合同被其他未删除计划使用时返回“多计划归属规则尚未确认”，这是临时安全阻断而非擅自确立永久唯一规则。异常识别不会自动批量修复历史数据。
