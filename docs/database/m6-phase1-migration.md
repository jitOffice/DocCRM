# M6 第一阶段数据库迁移（第三轮更新）

## 第三轮：第 18 个迁移

2026-11-16：源码由 17 增至 18，新增唯一时间戳 1794572000000-M6ReassignPolicyRepair.ts。只读复核开发连接仍为 doccrm_dev，migrations 仍为 5 条，因此当前为 **5/18，13 个待执行（6—18）**。没有执行开发库迁移、Seed、Reset 或业务写入，.env 哈希未变。

第 18 个迁移创建 m6_reassign_repair_backup（幂等）；用稳定主键 INSERT IGNORE 保存实际删除的 SALES/DELIVERY 改派 grant 与 delivery/reassign/SELF/includeDescendants=0 Scope 的原值，然后仅删除这些错误默认项。ADMIN、SYS_ADMIN、SALES_MANAGER、自定义角色、其他 Scope/业务权限不受影响。重复 up 不会重复备份或扩大删除。down 仅在父角色/权限仍存在时 INSERT IGNORE 恢复备份中的记录，再删备份表；不会清空业务表或整体重设 RBAC，但会恢复此次纠正前的历史授权，必须理解回滚的权限含义。备份表属于迁移回滚元数据，不是业务备份。

第 14/17 个迁移使用文件内冻结权限/角色定义，防止运行时常量变化污染历史安装；运行时 Seed 同步定向纠错。第 6/10 个迁移权限字典 INSERT 改为 INSERT IGNORE，解决第 5 步已运行当前 Seed 时再次迁移撞现有权限记录的问题，保留既有记录，不修改 AI 能力。

4 项安装/升级专项和 18 个迁移 up/down/up 均在 doccrm_migration_test 通过。两者顺序执行，专项从专用空测试库构造及清理，往返逐步验证表创建/删除。第 18 个迁移尚未在开发库应用。

开发 migrations 实际记录：InitSystemTables1763000000000、M1OrganizationPermissions1763200000000、M1CrmCore1794550000000、M1FinanceCore1794556000000、M1Notifications1794558000000。原独立审查的 5/17 未改变分子；历史 16→17 可由新增 M6Phase1Closeout 源文件解释，17→18 由本轮修复迁移解释。历史 8/16 与当前 5 条之间的执行历史缺少连接/备份/日志证据，不能认定回滚、换库或丢记录，不作猜测。

## 原第一阶段记录（历史为 17 个源码迁移）

# M6 第一阶段数据库迁移

新增第 17 个迁移 1794571000000-M6Phase1Closeout.ts，提供完整 up/down。

- contract_amendment：原合同/客户 FK、base_version、original_snapshot、proposed、differences、reason、applicant_id、version、审批实例/状态/意见、applied_by/at/version、归属及审计时间。
- delivery_handover：project_id、version 唯一键、actor_id、reason、previous_owner/next_owner 快照、notifications、created_at。
- service_ticket：可空 delivery_id、索引及交付项目 FK。
- customer_success_plan：可空 ticket_id、索引及服务工单 FK。
- 新增四项功能权限与默认角色关联；不扩大任何业务 DataScope。

down 先删除新增关联 FK/字段，再删除交接及申请表，清理新增权限的角色关联与字典。测试恢复只在专用迁移验证库进行。

2026-11-16 只读核查：当前根 .env 指向 doccrm_dev，其 migrations 表实际为 5 条（系统、组织权限、CRM、财务、通知），不是指令所述 8 条。共 17 个源码迁移，因此该连接有 12 个待执行（6—17）。本阶段未运行开发库 db:migrate/db:seed/db:reset 或回滚，未修改 .env 和开发业务数据。需负责人确认是否应使用另一已有数据库；未经确认不自行切换连接或补迁移。

doccrm_test 由带数据库名/环境/Redis 断言的测试入口执行测试迁移；doccrm_migration_test 由原 verify:migrations 运行，已验证 17 个迁移逐个 up/down/up。测试初始化、清理仅限这两个专用测试数据库，Redis 使用 DB 1，图谱使用 doccrm_m0_test。
