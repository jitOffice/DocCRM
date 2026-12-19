# 本地 CRM MVP 阶段交付报告

日期：2026-11-13。项目目录 D:\AICRM。M1-A 已获负责人确认接管，独立财务角色方案已获明确确认。

## 交付边界

P0 已实现并通过真实浏览器闭环：登录、权限导航、客户、联系人、线索资格与事务转化、商机阶段与成交、任务、跟进、真实工作台、管理后台与审计。使用 MySQL/Redis/FalkorDB 实际服务，没有用 Mock 替代业务持久化。

P1 报价、合同、付款计划、回款与站内通知/到期提醒已实现，并通过真实浏览器阶段验收。M1 整体未完成，M2—M7 均未宣称完成。正式审批、签章、交付与客户成功、审批待办及外部通知、JitWord 文档、AI、知识图谱业务仍须继续开发。

## 使用入口

- 前端：http://127.0.0.1:5173
- API：http://127.0.0.1:3000/api/v1
- Swagger：http://127.0.0.1:3000/api/docs
- 健康检查：http://127.0.0.1:3000/health/ready

演示销售：sales.demo@doccrm.local；密码使用服务端已有 SEED_ADMIN_PASSWORD，不在聊天、文档、前端或日志中输出。管理员继续使用原配置。角色决定菜单，不同角色看到的内容与动作不同；SYS_ADMIN 没有隐式业务或财务权限。

财务权限：管理员在“系统管理 → 用户管理 → 角色”显式分配 FINANCE。销售分别在客户详情、合同详情“共享权限”授予财务人员查看。财务在“回款管理”建立本人计划并登记到账凭证。浏览器脚本创建的用户和记录均有 [验收] 标记，只用于本地合成数据验证，不是实际企业员工自动授权。

## 运行与迁移

保留现有仓库、main 分支、MySQL 服务、WSL 容器与数据卷，未提交 Git，未修改真实 .env 或依赖锁文件。

初始化参照 README。五个迁移已应用本地开发库；迁移回退仅在 doccrm_migration_test 验证。测试 reset 只允许 doccrm_test，不删除开发库记录。

WSL 分发名称 Ubuntu；infra:up 保持 WSL 后台存活，服务使用已有持久化卷。Redis/FalkorDB Windows 转发仅监听回环。API 继续沿用 M0.1 的 0.0.0.0 监听，不能称全部服务均仅本机可见。前端保持 Vite 127.0.0.1、allowedHosts、fs.strict 和编辑器接口阻断。

## 真实验证证据

- frozen-lockfile 安装成功，pnpm-lock.yaml 未修改。
- P0 API 单元 26 项、Web 13 项、真实集成 45 项通过。
- 财务加入后 API 单元 29 项、Web 13 项通过；完整真实集成 57 项、6 个套件通过，包括通知、审计接口授权与真实 Bull 到期处理。
- 五个迁移 up → 通知 down → 财务 down → CRM down → M1-A down → M0 down → up，通过。
- P0 Playwright/Edge 22 项，最后两轮完整流程通过，涵盖 1440/1280 视口、刷新持久化、重新登录和管理员界面。
- 独立 Edge/Playwright 财务完整验收 13 项通过，截图与结果 JSON 已保存。
- 通知浏览器完整验收 4 项通过，实际等待 Bull 定时扫描，验证已读和受保护的详情跳转。
- 最终 lint / format / build 通过；生产构建仍有 TDesign 主包体积告警。
- 基础设施认证拒绝、Cypher、重启持久化与 Windows 连通性通过。安全检查与既有扫描门槛通过；现存生产 11 moderate，全部 4 low / 23 moderate / 1 high，Vite high 维持既有风险缓解，不能称零漏洞。

浏览器证据保存在操作者工作区 .work/browser-acceptance-final 与 .work/finance-browser 与 .work/notification-browser；脚本在仓库 scripts/browser-smoke.mjs、scripts/browser-finance.mjs、scripts/browser-notifications.mjs。脚本不拦截业务接口，不注入假数据响应。失败的 DatePicker、抽屉选择器与幂等时间精度问题已如实排查，修复后重新执行。

## 未接通与前置条件

JitWord 官方 https://inner.jitword.com/#what 已核实，服务端换票/revoke 结构和配置验证已实现，签票入口保持关闭。真实 .env 缺 JITWORD_TENANT_KEY、JITWORD_PROVIDER_KEY、JITWORD_CLIENT_SECRET；由管理员安全配置，不能发到聊天。还需完整 Webhook 签名原文/事件格式、指定版本正文与定位协议。公开页面 HTTP 200、无凭据签票 401 只证明公开端点可达，不是集成接通。

正式合同文件绑定、JitWord 协同、AI 证据与正文索引、图谱来源同步、审批待办及外部通知、正式法务审批、电子签章、合同修订、交付/验收与客户成功尚未完成。AI 和图谱没有以静态假结果冒充接通。后续按总控指令继续推进 M1—M7。

## 文件、API 与页面索引

机器可读验证摘要见 [mvp-verification.json](mvp-verification.json)，共 39 项真实浏览器检查全部通过。

完整新增与修改文件见 [文件清单](mvp-file-manifest.md)。API 与模型见 [P0 说明](../m1-b-crm-mvp.md)、[P1 财务说明](../m1-c-finance.md)、[P1 通知说明](../m1-d-notifications.md)；权限与资金规则见 [ADR-0012](../decisions/ADR-0012-financial-permissions-and-ledger.md)。

## 截止交付后的 M1-E 增量

继续完成商机阶段看板、线索来源统计和“我的线索”。完整集成回归现为 59 项、6 套件通过；新增销售视图浏览器验收 5 项通过，与原 P0/财务/通知共 44 项检查。原 17:23 里程碑的 57 项集成结果保留在验证摘要中，后续增量单独记录。

新增 GET /opportunities/board、GET /leads/sources，使用当前权限过滤、完整阶段汇总和有界来源分组。无新增迁移或依赖。详见 [M1-E 说明](../m1-e-sales-views.md)。M1 整体和 M2—M7 尚未完成，客户合并、正式审批和外部文档/AI/图谱能力保持未完成状态。
