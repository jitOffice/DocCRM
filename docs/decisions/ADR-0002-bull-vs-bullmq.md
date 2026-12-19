# ADR-0002：异步队列选择 Bull 4.x

- 状态：Accepted
- 日期：2026-11-13

## 背景

基线要求 Redis + 异步任务队列，并允许在 Bull 与 BullMQ 中选择一种后冻结，禁止混用。项目使用 NestJS 10.x，Node.js 24。

## 决策

选择 **Bull 4.16.5 + `@nestjs/bull` 10.2.3**，并冻结版本：

- `@nestjs/bull` 10.x 的 peer dependency 明确支持 NestJS 10。
- Bull 4.x 与 Redis 7.x 兼容，满足基线“Redis + Bull”的表述。
- M0 只建立 `system` 队列与 `noop` 处理器，不提前实现业务任务。
- 队列连接使用独立 Redis 连接配置，前缀为 `${REDIS_KEY_PREFIX}bull`。
- 禁止同时安装 `@nestjs/bullmq`/`bullmq`。

## 后果

- 统一队列技术，M1—M7 复用。
- Bull 4 已进入维护期，升级到 BullMQ 需要新的 ADR 与完整回归。
- 队列健康状态纳入 `/health/dependencies` 诊断。

## 备选方案

- BullMQ：与 NestJS 10 兼容，但基线正文优先使用 Bull；M0 无迁移必要。
- 自研 Redis 队列：可靠性与可观测性不足，不采用。
