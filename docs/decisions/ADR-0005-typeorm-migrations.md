# ADR-0005：TypeORM Migration 与禁用 synchronize

- 状态：Accepted
- 日期：2026-11-13

## 背景

M0 需要可重复、可回滚、可审计的数据库结构管理。基线明确禁止使用 `synchronize` 自动同步生产数据库，禁止直接改库代替 Migration。

## 决策

- TypeORM `synchronize: false`、`migrationsRun: false`，应用启动不自动迁移。
- 所有结构变更通过 TypeORM Migration，文件名带时间戳，类名带同一时间戳。
- 提供 CLI 数据源 `apps/api/src/database/data-source.ts`，与运行时共享环境变量和 Joi 校验。
- 初始 Migration 创建 `sys_user`、`sys_refresh_token`、`sys_operation_log`，包含索引、外键、utf8mb4 与 UTC datetime。
- `down` 必须与 `up` 对称；回滚只允许最近一个 Migration。
- 独立验证库 `doccrm_migration_test` 执行 up → down → up。

## 后果

- 部署必须显式执行 `pnpm db:migrate`。
- 开发者必须审查自动生成的 Migration，禁止直接改数据库。
- M1 业务表沿用同一流程。

## 备选方案

- `synchronize: true`：不可审计，可能破坏数据，明确禁止。
- Prisma：与冻结 TypeORM 基线冲突。
