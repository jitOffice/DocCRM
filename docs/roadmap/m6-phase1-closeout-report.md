# DocCRM M6 第一阶段交付及第三轮修复报告

## 第三轮修复（当前结论）

2026-11-16，D:\AICRM；保持 feature/m6-phase1-closeout / 764964b。开工前原 41 个已跟踪修改、25 个新增文件及全部 SHA-256 与独立审查快照匹配，备份后在现有成果上修复，未清理或重建工作区。.env 哈希保持一致。

R01、R02、R04 以及 R05—R09 共 8 项修复关闭；R03 的已知关系校验、异常识别及阻断已实现，但续约原合同有效状态、同一结果合同多计划归属两项业务规则未确认。用户明确回复“尚未确认，保留明确阻断”。RENEWAL 仅可维护意向草稿及补充真实同客户原合同；进入执行、IN_PROGRESS/AT_RISK、WON 返回明确中文阻断。不得宣称续约业务已完全验收或无条件进入下一阶段。

修复内容：历史迁移权限常量冻结、默认错误授权定向纠正；合同创建/草稿编辑及审批/签署入口报价互斥；工单被计划引用后冻结父关系，提供有权限和版本保护的历史异常修复及实际前后值审计；统一北京时间与 BI 取消口径；补齐商机/转换线索跟进；候选权限与业务过滤后分页、远程搜索及额外部门；后端标准化回款审计目标。

新增第 18 个迁移 M6ReassignPolicyRepair1794572000000；只纠正 SALES/DELIVERY 默认改派功能授权和对应 SELF Scope，保留管理员、经理、自定义授权及其他业务权限。down 按备份恢复此次实际删除的历史授权，因此回滚会恢复旧授权，应明确评估。第 6、10 个迁移权限插入改为 INSERT IGNORE，以兼容已有种子权限字典的升级路径，无新 AI 开发。

当前专用数据库验证结果如下，取代下方历史结果作为本轮证据：

| 检查 | 本轮最终结果 | 证据 |
| --- | --- | --- |
| `pnpm test:integration` | 19 套件 166/166；包含原 17 套件 148 项及新增 2 套件 18 项 | r3-integration-final.log |
| 新增真实业务专项 | m6-round3 14/14；HTTP、真实 SQL、事务、并发、权限 | 同上 |
| 新增权限安装/升级专项 | m6-policy-upgrade 4/4；空库、已有角色升级、旧授权纠正、回滚及重复 Seed | 同上 |
| 既有 M6 / RBAC / 财务回归 | m6-closeout、delivery、tickets、customer-success、m1-rbac、finance、approvals 等随全量通过 | 同上 |
| `pnpm test` 后端 | 13 套件 69/69；原 62 项 + 北京时间边界 7 项 | r3-unit-final.log |
| `pnpm test` 前端 | 8 套件 31/31；原 28 项 + 远程选择/状态/回款跳转 3 项 | 同上 |
| `pnpm typecheck` | Shared / API / Web 全部通过 | r3-typecheck-final.log |
| `pnpm lint` | 退出码 0，0 错误、0 警告 | r3-lint-final.log |
| `pnpm build` | Shared / API / Web 全部通过；前端仍有约 1.66 MB 公共包告警 | r3-build-final.log |
| `pnpm verify:migrations` | 18 个迁移 up → 逐个验证逆序 down → up；只使用 doccrm_migration_test | r3-migrations.log |
| OpenAPI | 隔离配置重新导出，180 路径 / 237 操作 | docs/api/openapi.json |

测试安全入口在执行迁移前检查实际 DataSource.database=doccrm_test；迁移专项和往返脚本仅允许 doccrm_migration_test。业务测试 Redis DB 1 / FalkorDB doccrm_m0_test。升级专项清理和构造已有角色场景只发生在专用迁移测试库；开发库没有执行迁移、Seed、Reset 或业务写入。

开发库只读复核仍为 doccrm_dev，migrations 5 条；源码从 17 增至 18，故现为 5/18，13 个待执行。过去 8/16 的变化原因缺少可验证日志，仍不作猜测；详见数据库迁移说明。新功能在旧结构开发库不能直接启用。

本轮新增 28 项自动断言（集成 18、API 单元 7、Web 单元 3）。原 customer-success 普通任务/商机/达成用例改用 UPSELL，续约相关负向和业务待确认阻断改由新专项显式覆盖，不能把其视为续约正向验收。前端单元使用 API 替身；后端专项未替换业务服务、数据库、锁或 RBAC。未验证真实 JitWord、真实模型、生产规模、完整人工 UI 或最终生产验收。

修改文件及逐项说明见 m6-phase1-file-manifest.md 和聊天 outputs/DocCRM-M6-第三轮修复报告.md。完整接口同步至 api-contract.md / openapi.json；未提交、推送、合并或切换分支，未开展第二阶段。

## 原第一阶段交付记录（历史，不作为本轮验收结论）

以下保留原交付文字及当时的限制、测试数字；其中 500 人截断、续约可达成、17 个迁移等描述以本页第三轮结论及配套文档为准。

# DocCRM M6 第一阶段开发交付报告

2026-11-16；项目 D:\AICRM。开发起点 main@764964b，工作区干净后创建 feature/m6-phase1-closeout。实现与自动验证已完成，未提交、推送或合并，未启动第二阶段。

1. **完成的功能**：合同变更独立申请、快照/差异、草稿编辑、复用审批及撤回/驳回、显式应用、版本和财务约束、并发与重复请求保护；统一真实经营统计和授权下钻；跨部门/团队交付改派、历史与站内通知；客户生命周期统一关联、全记录分页及已有审计事件追溯。没有通过放开正式合同编辑或伪造业务数据实现功能。
2. **文件**：完整修改/新增清单见下方文件清单及 docs/roadmap/m6-phase1-file-manifest.md。主实现位于 finance/amendment.*、approvals、lifecycle/closeout.*、operations/delivery/ticket/success-plan、权限/迁移及对应 Vue 页面和组件。
3. **数据库结构**：新增 contract_amendment、delivery_handover 两表；service_ticket.delivery_id、customer_success_plan.ticket_id 两字段及索引/FK。沿用 contract_revision 存历史，不改写历史应收/回款。第 17 个迁移带回滚，测试往返通过。
4. **接口**：新增 12 个操作、11 个路径：合同变更列表/创建/草稿编辑/正式应用；交付候选/改派/交接历史；经营总览/候选/业务明细；客户生命周期/客户全部记录分页。原 /approvals 的 submit/approve/reject/withdraw 和模板增加 contract_amendment 类型。原工单/成功 DTO 增加可选链路 ID。完整 API 现在 178 路径、235 操作，见 docs/api/api-contract.md 和 openapi.json。
5. **权限**：crm:contract:amend、crm:contract:apply-amendment、ops:delivery:reassign、bi:overview:read。种子、角色及迁移同步；沿用当前父业务与 update 数据范围。SYS_ADMIN 无隐式事实访问权；交付两个状态写接口装饰器从 read 修正为 update，验收仍额外检查 accept。
6. **前端**：合同详情增加变更、对比、审批和应用；审批模板/详情支持合同变更；新增 /business-overview；交付详情增加部门/负责人/团队选择与交接通知；客户详情增加全生命周期分页；服务工单/客户成功表单增加关联选择。保留现有 TDesign、Router、Pinia 与 UI 风格。
7. **自动化结果**：单元 API 62/62、Web 28/28；集成全量 17 套件 148/148，最后生命周期分页复测 9/9；类型检查、ESLint、前后端构建通过；17 个迁移专用库 up/down/up 通过。前端保留既有公共包体积警告。开发自动验证不等于最终人工或生产验收。
8. **未完成/启用条件**：当前开发库没有应用待执行迁移，故旧结构的开发环境尚不能直接使用新功能；此项依用户禁止自动迁移要求保留。没有进行最终人工验收或生产规模验证。候选接口最多检查 500 个启用用户，生命周期业务每页 100 条，审计显示最近 200 条；超大组织的候选检索/分页和历史时点 BI 不在本次实现范围。原“独立开发实施基线”原件在仓库中仍未找到，沿用现有 PRD/ADR 和本轮明确指令。
9. **需业务负责人确认**：实际开发数据库是否为当前 .env 的 doccrm_dev；是否需另行授权应用迁移；已结清合同金额/币种变更及应收联动采用当前保守规则；同报价拆分合同目前禁止；同期统计为两周期入选记录的当前结果，不能当作历史时点快照。
10. **迁移实况**：当前连接 doccrm_dev 只读核查为 **5 个已执行 / 17 个源码迁移，12 个待执行**，与指令所述 8 个不同。未执行任何开发库迁移/种子/重置/回滚，未改 .env。doccrm_test 与 doccrm_migration_test 已完成 17 个迁移测试。
11. **Git**：feature/m6-phase1-closeout，HEAD 764964b3d19e9819d59300ead8731f38aeef7831；工作区包含本阶段未提交修改和新增文件，无 commit/push/merge/reset。

设计与口径：m6-phase1-contract-amendments.md、m6-phase1-bi-definitions.md、m6-phase1-delivery-authorization.md、m6-phase1-l2c-relations.md；数据库说明 docs/database/m6-phase1-migration.md；测试报告 docs/testing/m6-phase1-automation-report.md。
