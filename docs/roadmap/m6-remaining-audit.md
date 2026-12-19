> 2026-11-16 更新：M6 第一阶段合同变更、统一 BI、交付改派和 L2C 追溯已开发并通过隔离自动测试。详见 [本阶段报告](m6-phase1-closeout-report.md)。开发连接只读核对实际为 5 个已执行迁移，仍未应用待执行结构；下文为历史记录，不代表本次迁移或生产验收状态。

# M6 剩余链路核对与准确入口

2026-11-15，本轮工单与客户成功/续约已实际接入。该文件记录代码核查，不能代替剩余功能实现或最终验收。

| 领域 | 当前真实代码 | 尚缺事项 |
| --- | --- | --- |
| 服务 | TicketService/附件/页面，人工分派、受理、处理、关闭、评价、SQL 统计及超时通知 | 大规模时效、附件清理/配额与更多生产验证 |
| 客户成功 | SuccessPlanService/页面，人工健康依据、续约增购、确认后任务/商机、真实合同达成 | 更完整经营评估、跨团队交接、更多服务与续约自动规则 |
| 财务 | FinanceService.savePlan/record/reverse、planTotals、不可变内容版本；独立 FINANCE、定点金额、行锁、幂等登记与冲销 | 合同变更后计划的受控联动、统一应收/经营 BI 及更完整对账验收 |
| 任务/通知 | 工单/客户成功已复用真实通知；客户成功人工确认后复用原 CRM 事务创建任务/商机 | 新业务审批适配与更全面自动协作规则 |
| 审批 | ApprovalsService 与 FinanceService.beginApproval/validateApproval/applyApproval，仅 quote/contract | **合同变更尚未接入**，不能绕过现有不可修改签署合同规则 |
| BI | 既有 CRM 汇总/漏斗，新增服务统计、人工评价、客户成功按币种计划金额 | 统一财务/交付/人员业绩/时间序列 BI、规模与权限验收 |
| L2C | 线索转化、报价/合同、交付、应收回款、工单、续约核心对象与关联均有实际实现 | 合同变更、跨团队归属交接、统一 BI 与完整端到端人工验收 |

## 下一实际开发位置：合同变更审批适配

目前 FinanceService.saveContract 明确拒绝直接编辑非 DRAFT 合同；ApprovalInstance 保存快照和业务版本，BusinessType 及 requireSupportedBusiness 仅接受 quote/contract。不要修改这些限制来假装完成合同变更，也不要复制第二套审批引擎。

继续时应新增明确的合同变更申请实体/Migration，保存原合同和预期版本、变更提案/材料依据，扩展既有审批引擎的授权业务适配。应用审批通过的提案时仍须人工确认、当前父业务/功能权限、并发版本与 MySQL 行锁；保留原合同内容版本，检查现有应收/已收约束，不重写或伪造历史回款。收款与核销权限仍由独立 FINANCE 控制。

重点文件：apps/api/src/finance/finance.service.ts、apps/api/src/approvals/approval.entities.ts、approval-policy.ts、approvals.service.ts；随后补真实 UI/集成测试和端到端链路，再进入统一经营 BI。M6 全部完成前继续暂缓 JitWord 真实联调。
