# DocCRM M1-F 开发交付报告

交付日期：2026-11-15（Asia/Shanghai）

## 1. 开发总结

基线为 `main / d2c75cdf14f3e6c0d895d45b7d757b7248f217b4`。开始时工作区干净；交付分支为 `feature/m1-f-approval`，HEAD 保持基线，所有修改均未提交、未推送。未覆盖已有用户修改，未更换前端技术栈，未改动依赖版本与锁文件。

| 功能       | 实际实现                                                                                                                                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 流程模板   | 创建、编辑、发布、停用；按数组顺序持久化节点；用户/角色选择；ANY/ALL；发布前检查有效用户及审批权限。                                                                                                         |
| 版本保留   | 已发布或停用版本编辑生成下一草稿版本；同系列发布时旧版本停用。实例固定引用模板 ID、版本，并保存节点配置和解析后的具体审批人。                                                                                |
| 审批引擎   | 提交时建立实例和首节点任务；按顺序推进；ANY 跳过同节点其他待办，ALL 等待所有任务；驳回或撤回取消待办。没有越级操作入口。                                                                                     |
| 并发与事务 | 实例悲观写锁串行处理；提交锁定业务记录；活动业务唯一键兜底；任务唯一约束防重复。业务状态、实例、任务、通知与审计在同一 MySQL 事务中提交或回滚。模板变更使用系列锁与 READ COMMITTED，避免等待锁后读到旧草稿。 |
| 报价集成   | 从现有详情发起。保存完整内容版本和明细快照；审批期间冻结修改、状态变更及归档；最终通过在 FinanceService 内复用原报价流转和有效期校验，从 DRAFT 进入 SENT。                                                   |
| 合同集成   | 独立保存审批状态、关联实例和原因；审批通过后为 APPROVED，业务状态仍为 DRAFT。签署仍走原有真实签署日期、档案编号、人工确认校验。                                                                              |
| 修改与重提 | 驳回/撤回后修改业务，关联最近原实例重提；已获批内容修改生成新版本后，也可关联原审批重新发起。旧业务快照与意见不被覆盖。                                                                                      |
| 工作台     | 我的待审批、我发起的、我已处理的；分页、数量、类型、申请人、部门、时间、节点、审批人、意见及操作。                                                                                                           |
| 审批详情   | 提交时业务快照、报价明细、申请人、节点进度、具体审批人、历史意见、完整操作时间线及原审批链接。                                                                                                               |
| 模板页面   | 使用真实用户/角色选项；节点增删、上下移动、规则配置、版本列表、发布和停用；长表单内部滚动。                                                                                                                  |
| 通知       | 复用 sys_notification 和 M1-D writer；首节点/下一节点待办、通过完成、驳回、撤回通知。通过与全部完成合并为一条最终结果通知；不重复发送同一业务事件。现有 Bull 扫描补偿缺失待办通知。                          |
| RBAC       | 新增 13 项权限；模板管理默认赋予 SYS_ADMIN，个人审批功能赋予已有业务角色。SYS_ADMIN 不自动获得业务审批和数据访问权。所有读操作同时限制参与关系及既有业务/客户数据范围。                                      |
| 审计       | 操作人、时间、操作类型、处理节点、前后状态、意见；同步写入 approval_action 和既有 sys_operation_log。财务审计补充审批状态、实例和原因。                                                                      |
| 停用审批人 | 身份验证及服务权限阻止停用用户操作；详情显示停用提示；保留任务，不自动跳过 ALL 人员。申请人可撤回，管理员调整模板后重新发起。                                                                                |

与 M1-A 至 M1-E 的关系：沿用用户、部门/团队及角色模型；沿用 PermissionService、DataScopeService 和服务端守卫；沿用 FinanceService、业务版本和状态校验；沿用现有通知表、通知去重、未读计算和 Bull 队列；沿用 Vue 3、Pinia、Vue Router、TDesign 和现有页面组件。

没有创建默认企业审批层级、审批金额阈值或新业务角色。发布模板意味着该业务类型的新发送/签署需要有效审批；没有启用模板且无审批历史的旧业务保留原流程。

## 2. 数据库与接口

正式新增 Migration：`apps/api/src/database/migrations/1794560000000-M1Approvals.ts`。

| 表                     | 关联与约束                                                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| approval_template      | 系列 ID + 版本唯一；创建人外键 RESTRICT。                                                                                                  |
| approval_template_node | 模板 + 节点顺序唯一；模板外键 RESTRICT。                                                                                                   |
| approval_instance      | 模板/版本、业务类型/ID/内容版本、申请人、申请人部门快照、业务归属快照、完整业务快照、已解析流程、原实例；模板/申请人/原实例外键 RESTRICT。 |
| approval_task          | 实例 + 节点 + 审批人唯一；审批人/状态索引；实例和用户外键 RESTRICT。                                                                       |
| approval_action        | 实例/时间索引；实例和操作人外键 RESTRICT；保留前后状态、意见与具体处理节点。                                                               |

`approval_instance.active_business` 为生成列：只有 PENDING 实例产生业务唯一键，防止同一业务同时存在两条活动审批。另设申请人/创建时间、业务类型/ID 索引。

报价、合同均新增 `approval_status`、`approval_instance_id`、`approval_reason`，关联实例外键 RESTRICT。业务数据引用以快照与业务标识保留，不对业务记录设置删除级联；业务归档后仍可查询获授权的审批历史。流程/用户的外键限制保证审批审计链不被物理删除。

Migration 已在独立 `doccrm_test` 执行；在独立 `doccrm_migration_test` 完成六个 Migration 的全部升级、逆序回滚、再次升级。没有向开发或生产数据库应用迁移，也没有写入虚构业务数据。

接口均以 `/api/v1` 为前缀，复用 JWT、DTO 白名单校验、响应信封、异常过滤和 Swagger：

- `GET /approvals/templates`、`GET /approvals/templates/:id`
- `POST /approvals/templates`、`PATCH /approvals/templates/:id`
- `POST /approvals/templates/:id/publish`、`POST /approvals/templates/:id/disable`
- `GET /approvals/available-templates`：申请人可用的已发布模板
- `GET /approvals/template-choices`：模板管理员使用的真实用户/角色选项
- `GET /approvals/inbox`、`GET /approvals/initiated`、`GET /approvals/processed`
- `GET /approvals/:id`、`POST /approvals/submit`
- `POST /approvals/:id/approve`、`POST /approvals/:id/reject`、`POST /approvals/:id/withdraw`

编辑模板携带 `expectedUpdatedAt`；提交业务携带 `expectedVersion`；处理审批必须携带当前分配给本人任务的 `taskId`。重提必须携带最近原审批的 `previousInstanceId`。驳回与撤回必须填写原因。

新增页面路由为 `/approvals/inbox`、`/approvals/initiated`、`/approvals/processed`、`/approvals/detail/:id`、`/approvals/templates`。通知可直达详情；普通用户无模板权限时路由守卫返回工作台。

## 3. 测试报告

| 检查                   | 最终结果                                                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| pnpm typecheck         | 通过，shared/API/web 全部类型检查。                                                                                                                          |
| pnpm test              | 通过：后端 9 个套件、44 项；前端 5 个文件、18 项，总计 62 项。                                                                                               |
| pnpm build             | 通过，shared/API/web 构建成功。                                                                                                                              |
| pnpm test:integration  | 通过：7 个套件、69 项。                                                                                                                                      |
| 审批专项复测           | 10 项通过，包含 191 字业务名称的通知长度边界。                                                                                                               |
| pnpm lint              | 通过，无错误和警告。                                                                                                                                         |
| Migration 往返         | 六个 Migration 全部 up → 全部 down → 全部 up，通过。                                                                                                         |
| 既有财务浏览器脚本     | 13 项通过。                                                                                                                                                  |
| 既有通知浏览器脚本     | 4 项通过，包含真实 Bull 定时扫描。                                                                                                                           |
| 既有销售视图浏览器脚本 | 5 项通过。                                                                                                                                                   |
| 新审批浏览器脚本       | 9 个检查组通过，包含真实模板编辑/发布、报价提交、双节点审核、处理意见、已处理记录、通知跳转、版本编辑、合同驳回/重提/撤回、无关用户 URL 访问及无权限模板页。 |
| 移动端                 | 390px / 768px 宽度下详情与列表无页面横向溢出；检查并修正长表单滚动与时间线排版。                                                                             |

审批 API 测试覆盖：ANY/ALL 并发、重复提交、重复处理、未来节点越级、操作他人任务、业务数据权限收窄、管理员无业务权限、撤回后任务失效、驳回原因、重新提交关联、修改后新版本审批、历史快照不变、模板版本不变、停用用户、角色审批人解析、通知与未读、补偿去重、业务归档后历史保留、数据库删除限制、业务校验失败时事务整体回滚。

所有 API/浏览器业务验收均使用真实 MySQL 持久化与真实 HTTP 接口，没有替换生产业务接口。单元/组件测试中的依赖替身只存在于测试文件。浏览器脚本现支持 `DOCCRM_BROWSER_ENV_FILE`，并强制要求测试配置中的 DB_DATABASE 为 doccrm_test。

测试环境：临时 Node 22.22.2、pnpm 9.15.9、独立 MySQL 8.4.13（13307）、隔离 Redis 8.0.5（16379）、FalkorDB 6.0.4 模块（16380）、Edge headless。Redis 与 FalkorDB 在 WSL 临时目录运行；下载的 FalkorDB 模块核对了官方 SHA256。项目原有依赖、容器配置和系统 MySQL 服务未更改。验收后已清理隔离测试库的业务数据，并关闭本次临时服务。

初始环境没有 node_modules 和 .env，系统 Node 24.14.0 低于锁文件中 nopt 的引擎要求；通过锁文件安装与临时兼容 Node 完成验证，未修改依赖以规避检查。构建仍有主包超过 500kB 的体积提示，不影响构建通过，本期未重构无关打包策略。

本次要求的测试没有遗留未执行项。开发/生产迁移、真实企业流程配置以及 JitWord 真实文档验收尚未执行，分别属于部署配置和外部接入范围，不能视为已完成。

## 4. 完整验收方案

1. 在实际环境配置数据库后执行 `pnpm db:migrate`；核对新增五张表、报价/合同审批字段及权限字典。既有库通过 Migration 获得已有角色的最小审批功能授权；不要通过赋予 SYS_ADMIN 来替代业务授权。
2. 模板管理员创建报价/合同模板，选择真实审批用户或角色，配置 ANY/ALL 与节点顺序后发布。保证审批人对对应报价/合同及其客户有既有数据访问权限；提交时会校验。
3. 用申请人打开有效期未过的报价草稿详情，发起审批。确认快照明细和待办数量；尝试修改、归档和手工改变业务状态，应被阻止。
4. 用第一、第二审批人分别处理；验证下一节点仅在前节点满足规则后出现；最后通过后报价为 SENT，申请人收到一条最终通过/完成通知。
5. 合同先驳回并填写意见；申请人修改资料后重提，查看原审批链接及旧快照。最终通过仅改变审批状态，不会伪造签署。真实签署登记仍需原有日期、档案编号与确认。
6. 在 PENDING 时撤回，验证原任务 CANCELLED，旧链接可看历史，旧操作请求失败。停用审批人后不能处理，由申请人撤回、调整模板并重新发起恢复。
7. 无关用户直接修改审批 ID，详情应拒绝访问；非本人任务不得同意/驳回。模板管理员没有业务授权时，也不能查看业务审批数据。
8. 查看我发起的、我已处理的和完整时间线；点击消息验证详情跳转与未读变化；刷新验证持久化。通过管理员审计日志核对关键操作前后状态。
9. 在 390px、768px 和桌面宽度检查节点配置滚动、详情快照、表格内部滚动和时间线可读性。

自动复测时先显式使用独立测试数据库并准备 `test/browser-fixtures.ts`：它要求 NODE_ENV=test、DB_DATABASE=doccrm_test 且会清理该测试库。浏览器服务器须连接同一独立库；提供隔离密码配置，并用 `DOCCRM_BROWSER_OUTPUT` 指向测试产物目录。此脚本不能用于真实业务库。

## 5. 遗留问题与外部依赖

- 商机提案：现有 OpportunityEntity 没有真实文档绑定，JitWord 尚未开放已验证的正文/版本接口。已保留 ProposalReviewAdapter 授权版本快照接口，未伪造文档、提案记录或审批完成状态。本期没有开放提案审批业务路由。
- 其他财务事项：现有付款计划是应收安排，回款是事实登记及冲销，没有已确认的付款审批状态和规则。本期保持原功能，未创建虚假付款审批或金额阈值。
- 停用审批人由申请人撤回后重新发起恢复；本期没有自动转交、代审批、超时升级、加签或会签人员动态替换，避免破坏原流程快照。
- 企业审批模板必须由管理员按真实制度配置；系统没有预置企业层级或默认审批角色。
- 本期提供提交/同意/驳回/撤回路径；DRAFT 和 CANCELLED 保留为统一模型状态，没有新增独立的审批草稿编辑或管理员取消页面。
- 审查与上述安全测试未发现已知 P0/P1 审批问题；这不替代实际部署环境的权限和企业制度验收。

## 6. M1-G 建议

优先完成真实文档绑定与 JitWord 接入：建立业务记录—文档—不可变版本关系，落实会话持久化、权限回收、Webhook 签名与指定版本正文契约，再接入商机提案评审。依赖是实际 JitWord 凭据、可验证的接口协议及文档权限生命周期，不能以模拟文档替代。

如企业更优先需要复杂流程，可在确认制度后扩展代理转交、离职任务治理、超时提醒与升级；应保留本期实例、快照和逐人审计语义。付款审批需先确认真实应付业务模型及会计规则，不能把现有回款事实记录改造成付款审批。

## 7. 文件变更清单

下面清单由交付时 Git 差异与新增文件生成。代码保留在 D:\AICRM，未提交、未推送。

<!-- FILE_MANIFEST -->

### 新增文件（23）

- `apps/api/src/approvals/approval-policy.spec.ts`
- `apps/api/src/approvals/approval-policy.ts`
- `apps/api/src/approvals/approval.dto.ts`
- `apps/api/src/approvals/approval.entities.ts`
- `apps/api/src/approvals/approval.permissions.ts`
- `apps/api/src/approvals/approvals.controller.ts`
- `apps/api/src/approvals/approvals.module.ts`
- `apps/api/src/approvals/approvals.service.spec.ts`
- `apps/api/src/approvals/approvals.service.ts`
- `apps/api/src/database/migrations/1794560000000-M1Approvals.ts`
- `apps/api/test/approvals.e2e-spec.ts`
- `apps/api/test/browser-fixtures.ts`
- `apps/web/src/__tests__/approvals.spec.ts`
- `apps/web/src/components/crm/ApprovalActionDialog.vue`
- `apps/web/src/components/crm/ApprovalStatusTag.vue`
- `apps/web/src/components/crm/SubmitApprovalDialog.vue`
- `apps/web/src/services/approvals.ts`
- `apps/web/src/views/approvals/ApprovalDetailView.vue`
- `apps/web/src/views/approvals/ApprovalListView.vue`
- `apps/web/src/views/approvals/ApprovalTemplatesView.vue`
- `docs/m1-f-approvals.md`
- `docs/m1-f-delivery-report.md`
- `scripts/browser-approvals.mjs`

### 修改文件（21）

- `apps/api/src/app.module.ts`
- `apps/api/src/database/data-source.ts`
- `apps/api/src/database/seeds/seed-finance.ts`
- `apps/api/src/database/verify-migrations.ts`
- `apps/api/src/finance/entities/contract.entity.ts`
- `apps/api/src/finance/entities/quote.entity.ts`
- `apps/api/src/finance/finance.service.ts`
- `apps/api/src/notifications/notifications.module.ts`
- `apps/api/src/notifications/notifications.service.ts`
- `apps/api/src/rbac/rbac.constants.ts`
- `apps/api/test/m1-rbac.e2e-spec.ts`
- `apps/api/test/test-app.ts`
- `apps/web/src/components/crm/NotificationBell.vue`
- `apps/web/src/layouts/AppLayout.vue`
- `apps/web/src/router/routes.ts`
- `apps/web/src/views/finance/FinanceView.vue`
- `package.json`
- `packages/shared/src/finance.ts`
- `scripts/browser-finance.mjs`
- `scripts/browser-notifications.mjs`
- `scripts/browser-sales-views.mjs`
