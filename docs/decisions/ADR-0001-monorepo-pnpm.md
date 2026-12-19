# ADR-0001：pnpm Monorepo 与共享契约包

- 状态：Accepted
- 日期：2026-11-13

## 背景

DocCRM 需要前后端统一类型契约、统一工程命令、统一 Lint/格式化，并避免多仓库版本漂移。基线要求 Monorepo、前后端类型共享、锁定依赖版本。

## 决策

- 使用 pnpm workspace，根目录统一管理依赖与脚本。
- 工作区包含 `apps/web`、`apps/api`、`packages/shared`。
- `packages/shared` 只包含跨端类型与常量，不依赖 NestJS/Vue。
- 统一 `tsconfig.base.json`、ESLint 9 Flat Config、Prettier 3。
- 根脚本统一 `dev/build/typecheck/lint/test`；`pnpm install` 后通过 `prepare` 构建 shared。
- 版本精确锁定，提交 `pnpm-lock.yaml`，CI 使用 `--frozen-lockfile`。

## 后果

- 优点：契约同步、命令一致、依赖可追溯。
- 代价：shared 包需要构建产物；根构建顺序为 shared → api → web。
- 禁止在 shared 中放入数据库实体或业务服务，避免跨层依赖。

## 备选方案

- 多仓库：契约同步成本高，不满足基线。
- npm/yarn workspace：与基线指定的 pnpm 9.15.9 不一致。
