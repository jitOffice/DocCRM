# M6 第一阶段：合同变更审批设计

2026-11-16；代码起点 main@764964b，功能分支 feature/m6-phase1-closeout。此文说明本地实现，不等同生产验收。

正式合同仍由原 FinanceService 禁止直接编辑。contract_amendment 是独立业务申请，并使用 contract_amendment 审批类型，复用模板、节点、审批任务、意见、通知、撤回及历史审批参与者授权。变更申请读取必须同时通过当前合同和客户的 RBAC/DataScopeService；编辑/提交仅申请人且须有 crm:contract:amend 和原合同 update 数据范围。

申请只接受已有字段 name、amount、signDate、effectiveDate、expiryDate、archiveReference、description。币种、负责人、客户/商机/报价关联和状态不可通过变更申请改写。保留 baseVersion、申请时间/人、原合同完整快照、提案、逐字段差异及原因。SIGNED、COMPLETED 可申请；COMPLETED 是现有已结清/归档完成状态，不等同软删除草稿。

草稿、驳回、撤回可编辑；审批中冻结；重新提交关联最近一次审批。审批通过只更新申请状态，不自动修改合同。应用需 crm:contract:apply-amendment、当前父对象读取及 update 数据范围，必须与 APPROVED 审批实例的业务 ID 和申请版本一致。

应用事务按合同→申请加行锁，再核对 baseVersion，条件更新 WHERE id/version 防并发覆盖，内容版本递增，新增不可变 contract_revision 快照并保留 amendmentId/amendmentApprovalId。原版本必须存在；历史付款计划引用的旧版本不改绑。申请保存 appliedBy/At/Version，重复应用同版本返回原结果，不再新增合同版本。不同获批申请竞争同一原版本只有一份能应用。

变更金额不得低于所有有效应收计划总额或已收金额。已结清合同不允许调整金额。应收联动由财务人员先通过现有计划/冲销流程核查，本次不自动改写应收或历史收款。所有动作写现有操作审计；应用完成向申请人和负责人写站内通知。合同详情保留原版本页签，并新增变更草稿、对比、审批跳转及显式应用入口。

需业务负责人后续确认的口径：是否允许已结清合同金额调整、是否需要币种变更及应收计划联动审批、是否允许同一报价拆分多份合同。当前采用上述保守约束，报价已关联非作废合同后禁止重复生成合同。
