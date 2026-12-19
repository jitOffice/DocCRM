# DocCRM 持续开发检查点

2026-11-15。D:\AICRM。**不是全项目或 M6 完成声明。** 本轮从准确入口“服务工单”继续实际开发，没有重复创建 M3/图谱/公海/交付模块。

## 本轮实际成果

- 服务工单：创建编辑、客户/联系人/合同关联、分配转派和本人受理、状态机、追加处理记录、私有附件、受理/处理时限及去重通知、明确关闭、人工登记客户评价、后端权限和审计、工作台及真实授权 SQL 统计。
- 客户成功与续约：人工健康评估依据、维护/续约/增购计划、状态和并发控制、确认后复用原 CRM 创建任务/商机、用实际成交商机及签署新合同核验达成、通知/图谱/分币种计划金额与页面。
- 保护跨业务链路：未关闭工单/进行中计划阻止不安全的客户或合同归档；接收人必须同时满足 read/update/accept 范围；保留独立 FINANCE 和原财务事务，不用改标签或扩大权限代替实现。

## 已完成验证

| 检查 | 最新结果 |
| --- | --- |
| 完整集成 | 16 套件，139/139 通过 |
| 服务/客户成功专项 | 工单 8 组，客户成功 6 组，均为真实基础设施 |
| API/Web 单元 | 62/62、28/28 |
| 类型、Lint、构建 | 通过；前端主包约 1.66 MB 既有体积警告 |
| 本轮浏览器 | 7 类流程，0 浏览器错误，1440/390 布局及真实附件下载 |
| 迁移 | 16 个在独立 doccrm_migration_test 完成 up/down/up |
| 开发库 | 仍 8 个已执行，9—16 待执行，未执行新增迁移/Seed/回滚 |
| OpenAPI | 隔离应用导出 167 个路径、223 个操作 |
| 安全门禁 | 通过；生产 11 moderate；全仓 4 low、23 moderate、1 既有 high、0 critical |

首轮整套 138 项通过后又补了接收人数据范围、长名称及归档边界，最终整套 139 项再次全部通过。没有保留失败结果为通过；修复了复杂统计列映射、原字节附件响应与浏览器测试选择器。模型调用 0，未执行 JitWord 真实联调；没有把 Mock 当业务实现。

## 数据库、API、页面与权限

本轮新增 Migration 15 M6ServiceTickets（三张工单/记录/附件表）、16 M6CustomerSuccess（客户成功计划与业务 FK）。其余 14 个迁移及未提交工作完整保留；`.env`、doccrm_dev 和已有数据未改。MySQL 唯一事实源，FalkorDB 仅投影，不引入依赖、Embedding 或向量库。

新增 `/service/tickets`、`/customer-success` 页面；API 对应 `/api/v1/service/tickets` 与 `/api/v1/customer-success/plans`，具体操作和 DTO 见最新 openapi.json。后端功能权限、当前数据范围及父业务权限同时验证；转派、关闭、评价、金额和业务联动不能仅靠前端按钮控制。

新增 7 个 ops:ticket 和 4 个 ops:success 权限；默认 SALES、SALES_MANAGER、CUSTOMER_SUCCESS 按 SELF/DEPARTMENT 工作，FINANCE 未自动增授服务或其它财务角色。管理员没有隐式业务事实访问权。评价为人工登记，健康评估及预计金额不冒充外部客户身份、AI 评分或实际收入。

## 仍未完成与准确续接

**下一入口：M6 合同变更的真实审批适配。** FinanceService.saveContract 仍禁止直接修改签署合同，既有审批引擎只接受 quote/contract。阅读 m6-remaining-audit.md，新增明确申请与持久快照，复用审批，保留原版本/应收/已收约束，再推进统一经营 BI、跨业务交接及完整 L2C 验收。

M3/M4/M5 核心功能保留，但外部真实模型质量、全部图谱边一致性及规模性能等尚未全部验收；M6 也未全部完成，因此继续暂缓 M2 JitWord 真实联调，M7 最终部署、恢复演练和交付也未完成。本检查点不关闭原开发任务。

## 文档和启动

阶段报告：m6-service-tickets-delivery-report.md、m6-customer-success-delivery-report.md；人工验收：docs/testing/m6-services-manual-check.md；文件清单：ai-graph-m6-file-manifest.md；进度：development-progress.md。

启动沿用 pnpm dev 与当前基础设施；新增结构仍按原要求待确认后显式迁移。私有附件可通过 TICKET_STORAGE_DIR 配置，不能公开为静态目录。测试用例运行时同一 doccrm_test 不得并行占用。

Git：main，HEAD d9edf9ff833bf733adb9a41530c5c7bfa353cdd5，全部改动未提交；没有 commit、push、reset、clean 或切分支。