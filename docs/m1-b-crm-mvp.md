# M1-B CRM 核心 MVP

日期：2026-11-13。范围：本地 P0 CRM 闭环。M1、M2—M7 整体仍在开发，不能视为产品最终验收。

## 已实现

- 复用 M0/M1-A 认证、用户、组织和多角色权限；系统管理员不隐式获得业务数据权限。
- 客户、联系人、线索、商机、任务、跟进记录的真实 MySQL API 和 Vue 页面。
- 列表搜索、状态筛选、白名单排序、分页（默认 20）、批量删除确认、表单、详情 Drawer。
- 客户规范化名称去重；主要联系人唯一约束及关联对象授权。
- 负责人目录按 SQL 数据范围过滤；经理可在被授权的部门范围内分配负责人。
- 线索跟进、资格判断、事务转化、行锁及重复转化防护。保留原线索、客户、联系人、商机、操作者和时间。
- 商机按 DISCOVERY → QUALIFICATION → PROPOSAL → NEGOTIATION → WON 推进，进行中可 LOST。成交/丢单必须有原因，成交前须填写金额与预计成交日期。
- 任务状态、完成时间和关联业务；电话、拜访、会议、邮件等活动。
- 业务操作与审计同事务提交；数据范围拒绝审计；变更字段列表；联系方式和沟通正文不进入审计明文。
- 个人/团队工作台真实统计。数量覆盖授权业务，金额只汇总 CNY，不将不同币种相加；本月边界为 UTC 月初，页面明示口径。
- SQL 分页及统计前执行多角色数据范围逐策略 AND 求交，并检查关联对象范围。
- UTC 应用时间戳订阅器，修正 mysql2 时区参数不改变 MySQL 会话时区造成的默认时间偏移。仅修正本轮标记演示数据的错误时间并留审计。
- 统一设计令牌、AppSidebar/AppHeader 和业务通用组件。文档、AI、图谱尚未接入的页面明确标记。

## 数据模型和 Migration

`1794550000000-M1CrmCore.ts` 创建 customer、contact、lead、opportunity、task、activity。各表有主键、外键、业务索引、时间戳及软删除；金额 decimal(18,2)，API 使用字符串。

开发库：doccrm_dev。测试库：doccrm_test。迁移回归库：doccrm_migration_test。synchronize 保持 false。

## API

以下资源均提供 GET/POST 集合、GET/PATCH/DELETE 单条、GET :id/history、POST :id/shares、DELETE :id/shares/:shareId：

- /api/v1/customers
- /api/v1/contacts
- /api/v1/leads
- /api/v1/opportunities
- /api/v1/tasks
- /api/v1/activities

其他接口：

- POST /api/v1/leads/:id/convert
- POST /api/v1/opportunities/:id/stage
- GET /api/v1/crm/owners
- GET /api/v1/reports/dashboard
- GET /api/v1/jitword/status（只报告状态，不签票）

系统管理继续使用现有 /api/v1/admin/*，不创建同义接口。

## 本地运行与数据

`pnpm install --frozen-lockfile`、`pnpm infra:up`、`pnpm db:migrate`、`pnpm db:seed:crm`、`pnpm db:seed:demo`、`pnpm dev`。

演示种子只允许 doccrm_dev，拒绝生产和测试库；只增加带标记的新记录，不重置既有密码或覆盖业务记录。默认授权种子仅用于显式初始化，定制角色后不要反复重置默认授权。

演示销售账号：sales.demo@doccrm.local。密码取服务器现有 SEED_ADMIN_PASSWORD，不写入前端或文档。系统管理员账号继续使用原配置。

地址：http://127.0.0.1:5173；API：http://127.0.0.1:3000/api/v1；Swagger：http://127.0.0.1:3000/api/docs。

## 阶段验证

- frozen-lockfile 安装通过，锁文件未修改。
- 类型检查、API 26 项及 Web 13 项单元测试通过。
- 真实 MySQL/Redis/FalkorDB 集成测试 45 项通过。
- 三个 Migration 在专用验证库 up → down CRM → down M1-A → down M0 → up 通过。
- Playwright 独立 Edge 浏览器首次完整业务验收 22 项通过，含 1440/1280 无页面横向溢出；组件整理后的最终复测另记测试报告。
- 基础设施健康、认证拒绝、Cypher、重启持久化和 Windows 连通性通过。
- security:check 与既有 security:audit 门槛通过。扫描仍报告 1 个 Vite 开发依赖 high、23 moderate、4 low；生产依赖 11 moderate，不能声称零漏洞。
- 生产构建通过；TDesign 主包仍有体积告警。

## 未完成及后续

P1 报价、合同、付款计划、回款与站内通知已通过真实浏览器阶段验收，详见 m1-c-finance.md、m1-d-notifications.md。阶段看板、来源统计和“我的线索”已在 M1-E 增量实现并验收。客户合并、正式审批与完整移动端交互仍未完成。

负责人已明确：采用独立财务角色，由管理员显式授权；SYS_ADMIN 不自动拥有财务编辑权。

JitWord 缺少凭据及完整服务端正文/Webhook 契约；当前仅完成关闭状态的适配结构和隔离单元测试，不代表真实联调。M3—M7 未完成。
