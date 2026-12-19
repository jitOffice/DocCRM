# 数据库与 Migration

2026-11-15：代码共 14 个迁移，开发库保留既有 8 个。新增 9 M3LocalDocuments（本地资料/片段）、10 M3AiProviders（Provider/调用记录）、11 M3AiWorkspace（会话/任务/草稿）、12 M4GraphProjection（Outbox/投影锁/重建）、13 M6ClientLifecycle（客户/线索公海字段）、14 M6Delivery（项目/交付任务）。14 个已在隔离验证库完成 up/down/up；新增迁移未在 doccrm_dev 执行。设计见 [ADR-0014](../decisions/ADR-0014-local-document-index.md) 及 roadmap 各阶段报告。下文早期迁移数量保留为历史记录，以 `pnpm db:show` 为实际执行依据。

## 1. 数据库基线

| 项目              | 值                                         |
| ----------------- | ------------------------------------------ |
| 数据库            | MySQL 8.4.13（Windows 本机服务 `MySQL84`） |
| 地址              | `127.0.0.1:3306`                           |
| 开发库            | `doccrm_dev`                               |
| 集成测试库        | `doccrm_test`                              |
| Migration 验证库  | `doccrm_migration_test`                    |
| 字符集 / 排序规则 | `utf8mb4` / `utf8mb4_0900_ai_ci`           |
| 时区              | 连接时区固定 `Z`，服务端与应用统一使用 UTC |
| ORM               | TypeORM 0.3.31                             |
| `synchronize`     | 永久关闭                                   |
| Migration 执行    | 显式 CLI，应用启动不自动执行               |

**禁止**使用其他项目的数据库，禁止 `drop database`，禁止删除 Docker 数据卷。三个 DocCRM 数据库由 `scripts/setup-mysql.ps1` 幂等创建。

## 2. 数据库账号

`scripts/setup-mysql.ps1` 创建专用账号：

- `doccrm@localhost`
- `doccrm@127.0.0.1`

账号密码来自根 `.env` 的 `DB_PASSWORD`，只授予三个 DocCRM 数据库的权限，不授予全局权限。真实密码不写入仓库。

## 3. 连接配置

NestJS 通过 `TypeOrmModule.forRootAsync` 读取 `config.database`：

- `host` / `port` / `username` / `password` / `database`：来自环境变量。
- `autoLoadEntities: true`：实体通过各模块 `TypeOrmModule.forFeature` 注册。
- `synchronize: false`、`migrationsRun: false`。
- `migrations`：`dist/database/migrations/*{.ts,.js}`（开发 CLI 使用 `src/database/migrations`）。
- 连接池：
  - `connectionLimit` 默认 10。
  - `waitForConnections: true`、`queueLimit: 0`。
  - `enableKeepAlive: true`、`keepAliveInitialDelay: 0`。
- `timezone: 'Z'`，`charset: 'utf8mb4'`。
- 启动重试：3 次，间隔 2 秒。

TypeORM CLI 数据源位于 `apps/api/src/database/data-source.ts`，会加载根 `.env` 并复用同一套 Joi 校验。

## 4. M0 系统表

### 4.1 `sys_user`

| 字段                    | 类型                  | 说明                             |
| ----------------------- | --------------------- | -------------------------------- |
| `id`                    | `varchar(36)` PK      | UUID                             |
| `username`              | `varchar(64)` UNIQUE  | 用户名，M1-A 新增                |
| `email`                 | `varchar(191)` UNIQUE | 登录邮箱，服务端统一小写         |
| `password_hash`         | `varchar(255)`        | Argon2id 哈希                    |
| `display_name`          | `varchar(100)`        | 显示名称                         |
| `phone`                 | `varchar(32)` NULL    | 手机号，M1-A 新增                |
| `primary_department_id` | `varchar(36)` NULL    | 主部门，M1-A 新增，FK 删除置空   |
| `status`                | `varchar(20)`         | `ACTIVE` / `DISABLED` / `LOCKED` |
| `auth_version`          | `int`                 | 认证版本，M1-A 新增              |
| `last_login_at`         | `datetime(6)` NULL    | 最后登录时间                     |
| `created_at`            | `datetime(6)`         | 创建时间                         |
| `updated_at`            | `datetime(6)`         | 更新时间                         |
| `deleted_at`            | `datetime(6)` NULL    | 软删除时间                       |

索引：`uq_sys_user_email`、`uq_sys_user_username`、`idx_sys_user_status`、`idx_sys_user_primary_department`。

### 4.2 `sys_refresh_token`

| 字段                   | 类型                | 说明                         |
| ---------------------- | ------------------- | ---------------------------- |
| `id`                   | `varchar(36)` PK    | UUID                         |
| `user_id`              | `varchar(36)` FK    | `sys_user.id`，级联删除      |
| `family_id`            | `varchar(36)`       | 令牌族，用于重放时整族撤销   |
| `token_hash`           | `char(64)` UNIQUE   | HMAC-SHA256 哈希，不保存明文 |
| `expires_at`           | `datetime(6)`       | 过期时间                     |
| `revoked_at`           | `datetime(6)` NULL  | 撤销时间                     |
| `replaced_by_token_id` | `varchar(36)` NULL  | 轮换后的新令牌               |
| `created_by_ip`        | `varchar(64)` NULL  | 登录 IP                      |
| `user_agent`           | `varchar(512)` NULL | 客户端 UA                    |
| `created_at`           | `datetime(6)`       | 创建时间                     |

索引：`uq_refresh_token_hash`、`idx_refresh_token_user`、`idx_refresh_token_family`、`idx_refresh_token_expires`。

### 4.3 `sys_operation_log`

| 字段                            | 类型                | 说明                              |
| ------------------------------- | ------------------- | --------------------------------- |
| `id`                            | `varchar(36)` PK    | UUID                              |
| `user_id`                       | `varchar(36)` NULL  | 操作人，不设外键以保留审计        |
| `action`                        | `varchar(64)`       | 事件名，如 `auth.login.succeeded` |
| `resource_type` / `resource_id` | `varchar(64)` NULL  | 资源标识                          |
| `result`                        | `varchar(20)`       | `SUCCESS` / `FAILURE`，M1-A 新增  |
| `summary`                       | `varchar(500)` NULL | 变更摘要，M1-A 新增               |
| `ip` / `user_agent`             | `varchar`           | 客户端信息                        |
| `trace_id`                      | `varchar(64)` NULL  | 链路 ID                           |
| `metadata`                      | `json` NULL         | 脱敏后的附加信息                  |
| `created_at`                    | `datetime(6)`       | 创建时间                          |

索引：`idx_operation_log_user_created`、`idx_operation_log_action`、`idx_operation_log_created`、`idx_operation_log_result`。

### 4.4 M1-A 组织与权限表

M1-A 新增 `sys_department`、`sys_department_member`、`sys_role`、`sys_user_role`、`sys_permission`、`sys_role_permission`、`sys_role_data_scope`、`sys_data_share`。详细字段、约束与权限语义见 [M1-A 组织与权限管理](../m1-a-organization-permissions.md)。

M1-B 业务表尚未创建。

## 5. Migration 清单

| 时间戳          | 类名                                     | 内容                                           |
| --------------- | ---------------------------------------- | ---------------------------------------------- |
| `1763000000000` | `InitSystemTables1763000000000`          | 创建三张系统表、索引与外键                     |
| `1763200000000` | `M1OrganizationPermissions1763200000000` | 用户扩展、组织、角色、权限、数据范围、审计扩展 |

`down` 顺序：M1-A 表与用户扩展 → M0 `sys_operation_log` → `sys_refresh_token` → `sys_user`。

## 6. 常用命令

```powershell
pnpm db:migrate      # 执行未执行 Migration
pnpm db:revert       # 回滚最后一个 Migration
pnpm db:show         # 查看执行状态
pnpm db:seed         # 开发管理员 + M1-A 角色/权限幂等 Seed
pnpm verify:migrations
```

直接使用 TypeORM CLI：

```powershell
pnpm --filter @doccrm/api migration:run
pnpm --filter @doccrm/api migration:revert
pnpm --filter @doccrm/api migration:show
pnpm --filter @doccrm/api migration:generate src/database/migrations/AddCustomerTable
```

新增 Migration 的流程：

1. 修改/新增实体。
2. 使用 `migration:generate` 生成初稿，人工审查 SQL。
3. 确保 `up` 与 `down` 对称，索引与字符集明确。
4. 在 `doccrm_migration_test` 执行 up → down → up。
5. 再在 `doccrm_dev` 执行 up。
6. 禁止直接改数据库结构，禁止启用 `synchronize`。

## 7. Migration up/down/up 验证

`pnpm verify:migrations` 使用独立库 `doccrm_migration_test`：

1. 清理该验证库中的 DocCRM 表。
2. `migration:run`，校验 M0 系统表与 M1-A 组织权限表全部存在，`migrations` 记录数为 2。
3. `migration:revert`，校验仅 M1-A 表被删除、M0 系统表保留。
4. 再次 `migration:revert`，校验 M0 系统表被删除。
5. 再次 `migration:run`，校验 `migrations` 记录数为 2。

实际执行结果见 [M1-A 测试报告](../testing/m1-a-test-report.md)。

## 8. 事务与一致性

- TypeORM `DataSource.transaction` 用于刷新令牌轮换；旧令牌使用悲观写锁。
- 登录失败审计与主流程解耦，审计失败不会阻断登录。
- 外键 `sys_refresh_token.user_id → sys_user.id ON DELETE CASCADE`。
- 用户采用软删除字段；M0 登录查询默认排除软删除记录（TypeORM `DeleteDateColumn`）。

基础事务回滚测试在 `apps/api/test/infrastructure.e2e-spec.ts`，验证插入后抛错会回滚。

## 9. 备份与回滚策略

- 开发环境每日可使用 `mysqldump` 备份 `doccrm_dev`；生产策略在部署阶段另行制定。
- Migration 回滚只回滚最近一个迁移；回滚会删除对应结构，必须确认无数据依赖。
- 禁止通过删除数据库、清空表或删除 Docker 卷来“修复”迁移问题。
- 生产部署前必须备份，并在预发布环境执行 up/down/up 验证。

## 10. 故障排查

| 现象                                        | 排查                                                                         |
| ------------------------------------------- | ---------------------------------------------------------------------------- |
| `ER_ACCESS_DENIED_ERROR`                    | 检查 `.env` 的 `DB_USERNAME/DB_PASSWORD`；重新运行 `scripts/setup-mysql.ps1` |
| `ECONNREFUSED 127.0.0.1:3306`               | 检查 Windows 服务 `MySQL84` 是否运行                                         |
| `Table 'doccrm_dev.sys_user' doesn't exist` | 执行 `pnpm db:migrate`                                                       |
| Migration 已执行但表不存在                  | 检查是否连接了错误的 `DB_DATABASE`                                           |
| `Unknown database`                          | 运行 `scripts/setup-mysql.ps1` 创建三个库                                    |
| 时间显示偏移                                | 确认连接 `timezone=Z`，前端按 ISO 8601 展示                                  |
