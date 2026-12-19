# M6 第一阶段第三轮自动化测试报告

2026-11-16。本轮在原 66 个未提交成果上修复后重新执行，不是复用历史通过数字。最终实现代码冻结后重新完成全量；不是生产或整套系统最终人工验收。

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

## 新增覆盖与真实性

新增共 28 项：m6-round3.e2e-spec.ts 14 组业务断言、m6-policy-upgrade.e2e-spec.ts 4 组安装/升级断言、closeout-period.spec.ts 7 项时钟边界、Web m6-round3.spec.ts 3 项组件断言。每组集成测试内包含多条正/负向和数据库状态断言，不将组内请求另计测试数量。

R01 在 doccrm_migration_test 模拟空安装、已有角色/权限在第 5 个迁移后的升级、错误默认 grants/Scope、ADMIN/经理/自定义/其他权限保留、重复执行及 down。R02 验证创建/编辑自排除/重复/并发绑定、金额币种、历史重复审批与签署。R03 验证草稿原合同补齐、错客户/缺失/新旧相同/首次签约/结果复用/明确业务阻断及普通计划。R04 验证多引用冻结、越权、真实前后审计、异常修复、失败回滚和并发交错。R06 验证卡片/下钻及部门时间一致。R07 验证三类来源、父记录权限、去重和稳定分页。R08 构造 505 名以上用户、额外部门团队、100 个以上交付/工单，验证末尾候选可达、授权及合同过滤。R09 构造 221 条真实回款、旧回款真实冲销，验证当前/后页目标、无效计划和撤权。

业务专项通过 HTTP 调用真实 Nest、MySQL、RBAC、行锁和审计，使用实际 Redis/Bull 和测试图；部分历史畸形状态及大批量样本直接插入隔离测试数据库，不是替换生产查询的 Mock。前端单元 Mock HTTP 边界以验证真实 TDesign 组件行为；日期单元仅替换时钟，不验证数据库。既有集成套件中有外部 JitWord/模型替身，不可据此宣称外部服务真实接通。

test-app.ts 在启动前断言 NODE_ENV=test / DB_DATABASE=doccrm_test / Redis DB 1，在 runMigrations 前再次校验实际 DataSource.database；resetDatabase 仍有独立校验。迁移升级和往返仅允许 doccrm_migration_test，顺序运行避免互相清理。FalkorDB 使用 doccrm_m0_test。没有迁移、Seed、Reset 或写入 doccrm_dev。

原 customer-success 通用任务/商机/WON 回归改用 UPSELL，避免把未确认续约规则当成正向已通过；真正续约草稿和拒绝路径由新增 R03 专项覆盖。完整续约正向闭环仍待业务规则确认。

## 失败及重跑记录

首次新增专项因测试数据缺 username、批量插入 ID 断言及已有 Seed 与历史迁移权限 INSERT 冲突失败；修复数据与断言，并将第 6/10 个迁移的权限插入改为 INSERT IGNORE 后专项 18/18。前端加载状态断言补等待真实渲染后通过。后续补审批/签署入口保护时误插入归档分支产生未定义 dto，第一次全量出现编译失败；已移除误插入，重新类型检查及整套集成 166/166。中间失败不计为通过；最终日志保存到聊天 outputs。

## 历史证据与验证边界

原阶段 148/148、最后 9/9、API 62/62、Web 28/28 和 17 迁移是独立审查前的历史证据。本轮重新运行原 17 套件，合并新增 18 项为 166/166；其中原 M6 专项 9 项已包含于全量，不重复加总。

未执行真实 JitWord/模型外部联调、生产规模压测、完整人工 UI 走查、开发库迁移或最终生产验收。前端约 1.66 MB 公共包告警保留。业务待确认规则仍阻断，不能用自动测试通过替代业务批准。
