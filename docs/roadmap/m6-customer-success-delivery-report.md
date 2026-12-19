# M6 客户成功与续约阶段记录

2026-11-15。CustomerSuccess 继续扩展已有 OperationsModule；不重复创建 CRM、任务、商机、财务或审批引擎。全项目尚未完成。

## 已实现

客户维护、续约及增购计划，关联当前授权客户和可选原合同；人工健康评估 HEALTHY/WATCH/AT_RISK、依据、目标日期、下一跟进时间、预计金额和币种。预计值明确标为计划，不冒充实际收入或 AI 预测。

计划状态 PLANNED → IN_PROGRESS/AT_RISK → WON/LOST/CANCELLED；版本控制与行锁防旧请求覆盖，关闭后保留审计且不能改写。实际达成必须引用同客户实际 SIGNED/COMPLETED 的新合同；若已关联续约商机，商机必须实际 WON 且与新合同一致，禁止只改标签声称续约成功。

创建跟进任务或商机需 confirmed=true，再检查当前计划和目标 CRM 功能及数据范围，复用 CrmService 的原事务写入，锁定计划后最多关联一个相应业务对象。保留对应记录 ID，可跳原 CRM 页面继续真实流程。默认商机阶段和录入概率沿用 CRM，不生成伪造预测。

当前授权范围的 MySQL 状态计数、分币种未关闭计划金额汇总、私人跟进到期通知及去重、审计历史；图谱增加 success、跟进任务和达成合同关系，仍由 MySQL 权限回源。

Migration 16 `1794570000000-M6CustomerSuccess` 新增 customer_success_plan 和业务关联 FK。新增 ops:success:read/create/update/execute，默认 SALES/SALES_MANAGER/CUSTOMER_SUCCESS 的 SELF/DEPARTMENT 范围，财务独立授权不变。开发库未执行迁移。

页面 `/customer-success`；API `/api/v1/customer-success/plans` 支持列表/统计、创建/编辑/详情、状态、确认任务/商机及历史。前端继续 TDesign。

## 验证及后续

6 组真实集成通过：角色及范围、金额聚合和版本、确认后任务写入、并发下单一商机、真实成交商机/签署合同达成约束、到期通知、历史与父授权撤回、长名称任务及原合同归档保护。浏览器补了人工评估、建计划、确认任务与商机、1440/390 布局两类场景。

完整回归、构建和 16 迁移 up/down/up 结果以 development-progress.md 为准。尚需继续合同变更的真实审批适配、跨模块经营 BI、更多 L2C 业务完整性，以及 M7 规模/权限/部署验收。现有报价/合同审批只支持 quote/contract，不能冒充已接入合同变更或所有 Operations 业务审批。
