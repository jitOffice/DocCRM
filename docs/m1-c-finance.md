# M1-C / P1 报价、合同与财务闭环

日期：2026-11-13。当前为本地 CRM MVP 增量，不是整个 DocCRM 产品最终验收。

## 已实现功能与权限

- 报价创建、编辑、查询、状态流转、明细、税额折扣计算、不可变内容版本。
- 合同创建、草稿编辑、内容版本、关联报价快照、人工登记线下签署、作废及结清校验。
- 多期付款计划、合同总额约束、应收/已收/未收、日期逾期状态。
- 实际回款登记并核销、严格幂等、并发超收防护、凭证重复防护、原因冲销与原记录留存。
- 独立 FINANCE 角色，由管理员显式授权；模板初始化不自动给已有用户分配角色。管理员与销售不隐式拥有财务写权限。
- 财务默认本人付款计划范围，客户、合同均需显式共享。撤销共享后立即拒绝后续操作。客服/法务等原有角色不被扩大到全量财务数据。
- 报价与合同共享、到期与撤销；客户详情共享界面。目录只显示员工姓名与 ID。
- 真实变更与审计接口及详情；统一表单、表格、抽屉、状态标签、搜索、筛选、排序、分页和草稿批量归档。

## 新增 Migration 与模型

`1794556000000-M1FinanceCore.ts` 新增 quote、quote_revision、contract、contract_revision、payment_plan、payment_receipt 六张表，具备外键、索引、归属、时间戳、软删除结构与有效回款凭证唯一约束。回款不提供物理删除 API。

已在 doccrm_migration_test 验证四个迁移完整升级、逐个回退、重新升级；已应用开发库。没有回退开发库、清除业务记录或删除数据卷。

## API 清单

- /quotes：GET/POST；/:id GET/PATCH/DELETE；/calculate POST。
- /quotes/:id/status POST；/:id/versions GET；/:id/history GET。
- /contracts：GET/POST；/:id GET/PATCH/DELETE。
- /contracts/:id/status POST；/:id/versions GET；/:id/history GET。
- /quotes/:id/shares、/contracts/:id/shares：GET/POST；/:shareId DELETE。
- /customers/:id/shares GET；既有 POST/DELETE 保留。
- /crm/collaborators GET；/crm/owners 支持 quote/contract/payment。
- /payments/plans GET/POST；/:id GET/PATCH；/:id/cancel POST；/:id/history GET。
- /payments/receipts GET/POST；/:id/reverse POST。

统一前缀 /api/v1，全部执行后端功能权限、数据范围与父业务对象授权。

## 页面与运行

前端 /finance/quotes、/finance/contracts、/finance/payments，导航按角色权限显示。销售创建报价、合同并分别共享客户与合同；管理员在用户管理中给财务人员分配 FINANCE；财务人员在回款管理中建立计划并登记回款。

新增初始化命令 `pnpm db:seed:finance`：仅增加缺失权限模板和角色，不给已有用户分配财务角色。定制授权后不要将初始化作为权限重置命令重复执行。

`pnpm test:browser:finance` 使用独立 Edge/Playwright、真实 API 与标记验收数据；密码仅从本地服务端环境在测试进程内读取，不输出、不写入前端。通过 PLAYWRIGHT_MODULE_PATH 指定已有 Playwright 模块；DOCCRM_BROWSER_OUTPUT 指定证据输出目录。

## 验证状态

- API 29 项、Web 13 项单元测试通过。
- 真实集成回归 52 项通过，覆盖新增财务七组事务与授权场景；包含新增审计接口的授权回归。
- 四个 Migration 完整回退与重跑通过。
- 类型检查和构建通过；独立 Edge/Playwright 完整财务浏览器验收 13 项通过，1440/1280 无页面横向溢出。
- 浏览器验证覆盖显式角色指派、精确报价、状态推进、线下签署登记、客户与合同共享、分期计划、部分回款、冲销、更正凭证、刷新持久化与合同结清。

## 未解决与下一步

正式法务审批、电子签章、合同变更/修订流程、合同正文及文件绑定、自动银行对账未完成；到期提醒和站内通知已在 M1-D 增量实现。JitWord 真实联调仍缺服务端凭据及正文/Webhook 完整协议，详见 jitword-integration-status.md。M1 与后续 M2—M7 保持未完成状态。

完整新增和修改文件清单见阶段交付文件清单；规则决策见 ADR-0012。
