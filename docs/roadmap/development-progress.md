> 2026-11-17 增量核对：main@4a47294，保留原52个修改与5个新增文件，未提交/推送。修复M6负责人SQL分页、远程选择、附件调度、生命周期历史、已确认续约规则及M6协同文档权限；私有模型限制和客户分析M6证据已接入。开发库只读19/20，20迁移仅在隔离验证库往返。JitWord关闭、模型配置0条，M0～M6尚不能宣称全部PRD完成。最新真实结果见 [本轮收尾报告](../testing/m6-final-closeout-2026-11-17.md)。

> 2026-11-16 更新：M6 第一阶段合同变更、统一 BI、交付改派和 L2C 追溯已开发并通过隔离自动测试。详见 [本阶段报告](m6-phase1-closeout-report.md)。开发连接只读核对实际为 5 个已执行迁移，仍未应用待执行结构；下文为历史记录，不代表本次迁移或生产验收状态。

# DocCRM 连续开发进度

更新时间：2026-11-15（Asia/Shanghai）。**全项目与 M6 尚未全部完成。** 本轮已从服务工单继续，实现服务工单完整核心流程与客户成功/续约核心链路；准确下一入口为 M6 合同变更审批适配、统一经营 BI 和 L2C 剩余缺口。

## 必须保留的约束

- 仓库 D:\AICRM，main，HEAD d9edf9ff833bf733adb9a41530c5c7bfa353cdd5。续接前已有未提交改动全部保留；没有 commit、push、reset、clean 或切分支。
- `.env` 和开发数据保留。代码共 16 个迁移，doccrm_dev 只读检查仍是 8 个已执行、9—16 待执行；仅在 doccrm_test / doccrm_migration_test 测试与回滚。不擅自升级开发库。
- MySQL 是唯一业务事实源；FalkorDB 仅投影，不用 Embedding/向量库，不换技术栈。本轮未新增依赖。
- FINANCE 独立且需显式指派，功能权限与限制性 AND 数据范围在后端共同验证，父关联对象当前权限必须满足。
- M6 未全部完成，继续暂缓 JitWord 真实联调。M2/M7 最终交付未完成。

## 阶段状态

| 阶段 | 当前状态 | 边界/剩余 |
| --- | --- | --- |
| M3-A/B | 保留原有本地上传/解析/版本/检索/原文定位 | PDF/OCR 等生产强化见历史报告，不能重复创建 |
| M3-C/D/E/F | Provider、问答、受控 Agent、人工任务草稿及工作台核心已实现 | 外部真实模型质量未验收；引用格式校验不等于语义验真 |
| M4 | Outbox、真实投影、当前授权节点/边、交互/重建管理已实现；增加 ticket/success | 完整边一致性和大规模性能尚待验收 |
| M5 | 授权业务快照与六类对象分析核心已实现 | 真实模型质量、关系上下文和校准预测尚待验收 |
| M6 公海/去重/交付 | 既有功能保留，不重复创建 | 跨团队交付改派、更多生命周期与交接待核对 |
| M6 服务工单 | 创建编辑、分派转派受理、状态机、处理记录、私有附件、时限、关闭/人工评价、权限审计、工作台/SQL 统计已实现；8 组真实集成通过 | 规模时效、配额/清理等生产强化待验收 |
| M6 客户成功/续约 | 人工健康依据、计划、真实任务/商机/合同联动、通知/图谱/分币种统计和页面已实现；6 组真实集成通过 | 更完整经营评估及交接/业务规则继续核对 |
| M6 财务/审批/BI | 财务原事务、核销/冲销、幂等/版本复用；通知和任务新增实际联动 | **合同变更审批适配、统一经营 BI、完整 L2C 验收尚未完成** |
| M2/M7 | 暂不进入真实 JitWord 联调与全项目最终完成判定 | 先完成 M6 及既有未验收项 |

## 本轮实际验证

- 最新完整集成：**16 套件、139/139 通过**。工单 8 组、客户成功 6 组，真实 MySQL/Redis/Bull/FalkorDB；没有业务 Mock。
- API 单元 62/62，Web 28/28；类型、Lint、全仓构建通过。补强了接收人 accept/update 数据范围、长名称生成任务及活跃合同/客户归档保护，补强后的完整回归再次通过。
- 本轮浏览器 7 类流程通过（工单 5、客户成功 2），含真实附件字节下载、跨账号转派、关闭评价、刷新及 1440/390 截图。模型调用 0，JitWord 真实联调未执行。
- 16 个迁移在 doccrm_migration_test 完成 up/逐项 down/up；开发库仍 8 个，未修改 `.env`。
- OpenAPI 已从隔离真实应用导出；精确路径/操作数见最新检查点与 JSON。
- security:audit 门禁通过；生产 11 moderate，全仓 4 low / 23 moderate / 1 既有 Vite high / 0 critical。前端主包约 1.66 MB 体积警告保留，不宣称零漏洞或生产验收完成。
- 新修复：复杂统计表达式的物理列名、附件原字节下载、转派接收人数据范围、长任务名边界。浏览器环境的 CORS 白名单和 TDesign 复选框选择器已修正，不放宽业务权限。

## 下一次准确执行入口

1. 先读本文件、remaining-development-plan.md、continuous-development-checkpoint.md、m6-remaining-audit.md，再检查 git status。所有已有功能与本轮改动均未提交，不能覆盖或重复创建。
2. **进入 M6 合同变更真实审批适配**：FinanceService.saveContract 仍禁止修改非 DRAFT 合同；ApprovalsService/BusinessType/requireSupportedBusiness 仅支持 quote/contract。新增变更申请实体/Migration，复用审批引擎、持久快照与版本约束，不通过放宽原保护冒充完成。
3. 应用变更需人工确认、当前权限、原合同并发版本与行锁；保留历史合同版本，核对应收/已收，不改写历史回款、不自动授予 FINANCE。然后继续统一经营 BI、跨业务交接和完整 L2C 人工/自动验收。
4. M6 全部完成后按约束进入 M2 真实 JitWord，再进入最终 M7。不得把本轮报告或核心能力标签当成全项目结束。
5. 同一 doccrm_test 不能并行运行集成、浏览器或 OpenAPI 导出；迁移回滚只限 doccrm_migration_test。当前全部验证进程已按各脚本正常结束，后续只在新修改后运行相应检查。

## 文件与报告

- 工单代码 apps/api/src/operations/ticket*、apps/web/src/views/crm/TicketsView.vue、services/tickets.ts；Migration 15。
- 客户成功代码 operations/success-plan*、CustomerSuccessView.vue、services/customer-success.ts；Migration 16。
- 测试 tickets.e2e-spec.ts、customer-success.e2e-spec.ts；浏览器 scripts/browser-tickets.mjs（pnpm test:browser:tickets）。
- 阶段报告 m6-service-tickets-delivery-report.md、m6-customer-success-delivery-report.md；人工步骤 docs/testing/m6-services-manual-check.md；剩余审查 m6-remaining-audit.md。
- 最新 M3 报告仍为 m3-ai-delivery-report.md，M3-A/B 历史报告保留。本文件记录续接状态，不关闭全项目任务。