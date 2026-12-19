# JitWord 代码迁移文件清单

日期：2026-11-17。无依赖新增，无锁文件变更。只在 D:\AICRM 实施源码改动；参考项目源码保持不变。

| 文件 | 类型 | 来源与用途 |
|---|---|---|
| `D:\AICRM\apps\api\src\documents\document-snapshot.entity.ts` | 新增 | 本轮快照实体、Migration、路由、测试或 CRM 界面 |
| `D:\AICRM\apps\api\src\database\migrations\1794574000000-M2DocumentSnapshots.ts` | 新增 | 本轮快照实体、Migration、路由、测试或 CRM 界面 |
| `D:\AICRM\apps\api\src\documents\document-snapshot.dto.ts` | 新增 | 本轮快照实体、Migration、路由、测试或 CRM 界面 |
| `D:\AICRM\apps\api\src\documents\snapshot-content.ts` | 新增 | MedDoc diffLines 实际移植；结合 DocCRM parser 重写 DOCX 校验 |
| `D:\AICRM\apps\api\src\documents\document-bindings.service.ts` | 修改 | 原 DocCRM 权限追加 authorizeSnapshot 与当前用户只读导出票据 |
| `D:\AICRM\apps\api\src\database\data-source.ts` | 修改 | 注册新实体、控制器、队列和 Worker |
| `D:\AICRM\apps\api\src\jitword\jitword.client.ts` | 修改 | JitArchives/MedDoc 只读票据换会话导出链路适配；现有签票校验保留 |
| `D:\AICRM\apps\api\src\documents\document-snapshots.service.ts` | 新增 | MedDoc 保存确认/版本/幂等/恢复设计适配 TypeORM/MySQL/Bull；CRM 业务批注重写 |
| `D:\AICRM\apps\api\src\documents\document-snapshots.controller.ts` | 新增 | 本轮快照实体、Migration、路由、测试或 CRM 界面 |
| `D:\AICRM\apps\api\src\documents\document-snapshots.processor.ts` | 新增 | 本轮快照实体、Migration、路由、测试或 CRM 界面 |
| `D:\AICRM\apps\api\src\documents\documents.module.ts` | 修改 | 注册新实体、控制器、队列和 Worker |
| `D:\AICRM\apps\web\src\services\document-snapshots.ts` | 新增 | 本轮快照实体、Migration、路由、测试或 CRM 界面 |
| `D:\AICRM\apps\web\src\components\crm\DocumentSnapshotsPanel.vue` | 新增 | 本轮快照实体、Migration、路由、测试或 CRM 界面 |
| `D:\AICRM\apps\web\src\components\crm\DocumentBindingsPanel.vue` | 修改 | 原文档面板新增历史与业务批注入口 |
| `D:\AICRM\apps\web\src\types\jitword.d.ts` | 修改 | 声明参考项目已使用的可选 getContent SDK 能力 |
| `D:\AICRM\apps\web\src\components\crm\JitwordEditorDialog.vue` | 修改 | 现有编辑器增量增加正文核验与分离保存状态 |
| `D:\AICRM\apps\api\test\helpers\snapshot-fixture.ts` | 新增 | 本轮快照实体、Migration、路由、测试或 CRM 界面 |
| `D:\AICRM\apps\api\src\documents\document-snapshots.spec.ts` | 新增 | 本轮快照实体、Migration、路由、测试或 CRM 界面 |
| `D:\AICRM\apps\api\jest-snapshots.config.cjs` | 新增 | 本轮快照实体、Migration、路由、测试或 CRM 界面 |
| `D:\AICRM\apps\web\src\__tests__\document-snapshots.spec.ts` | 新增 | 本轮快照实体、Migration、路由、测试或 CRM 界面 |
| `D:\AICRM\apps\api\test\m2-snapshots-offline.e2e-spec.ts` | 新增 | 本轮快照实体、Migration、路由、测试或 CRM 界面 |
| `D:\AICRM\apps\web\src\__tests__\jitword-editor.spec.ts` | 修改 | 回归及新增测试 |
| `D:\AICRM\scripts\browser-snapshots-offline.mjs` | 新增 | 本轮快照实体、Migration、路由、测试或 CRM 界面 |
| `D:\AICRM\apps\api\src\documents\document-bindings-m2.spec.ts` | 修改 | 回归及新增测试 |
| `D:\AICRM\apps\web\vite.snapshots.config.mjs` | 新增 | 本轮快照实体、Migration、路由、测试或 CRM 界面 |

另新增 docs/JitWord跨项目复用映射与迁移报告.md、docs/JitWord代码迁移文件清单.md、docs/JitWord迁移测试报告.md、docs/JitWord剩余厂商依赖清单.md。

## 复用归属

- JitArchives：exportDocument 的 ticket→session→DOCX 思路；commitVersion 的文件先存、事务失败补偿和不可覆盖留存方式。不是整模块原样复制，建档者 externalSubject、动态来源放行、错误透传均未搬入 CRM。
- MedDoc：diffLines 的有界 LCS 实际代码；双服务端导出核验、版本追加、事件幂等、租约恢复、原文校验及无正文通知的设计。Prisma/SQLite、医疗权限、宽松 Webhook 解析、未确认签名算法没有迁移。
- DocCRM 原有：JitWord Host authority/当前用户签票与撤票、biz_document_binding/biz_jitword_session、local_document 和全文索引、RBAC/范围、MySQL/Bull、通知 writer 与审计。
- 本轮新增：四张快照业务表、后台导出和保存请求管线、CRM 版本管理、CRM 快照恢复、版本业务批注/回复/提醒、前端历史和保存确认、定向单元/HTTP/浏览器离线验证。

## 存储与部署边界

正文保存在 DOCUMENT_STORAGE_DIR/crm-snapshots/<UUID>.docx，默认沿用原项目 var/documents 根目录。数据库存元数据及请求的预期正文，票据与会话 token 不进入新表、日志或客户端。现有文件不覆盖。新请求失败会补偿新文件；进程崩溃遗留无元数据文件保留 24 小时后由恢复流程清理。

新增 Migration 尚未在任何 DocCRM 数据库执行。当前开发库未具备新表时，快照接口返回中文数据库更新提示，既有文档绑定和本地上传逻辑继续保留。本轮不自动启用厂商、不迁移开发库、不重启/发布服务、不提交 Git。
