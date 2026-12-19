# ADR-0009：真实基础设施测试策略

- 状态：Accepted
- 日期：2026-11-13

## 背景

基线禁止用 Mock 冒充真实基础链路。M0 必须验证 MySQL、Redis、FalkorDB、Migration、认证生命周期和 Windows→WSL2 网络。

## 决策

- 单元测试使用 Jest/Vitest，覆盖纯逻辑、DTO、异常、响应、密码服务。
- 集成测试使用真实 MySQL（`doccrm_test`）、真实 Redis（DB 1）和真实 FalkorDB（`doccrm_m0_test` 图）。
- 集成测试通过 Nest `Test.createTestingModule` 启动完整 `AppModule`，应用与生产相同的全局前缀、管道、过滤器、拦截器、Cookie 解析。
- 测试数据使用独立测试库与 Redis DB 1；每个测试清理限流 key，结束后清理表。
- 不使用 SQLite 或内存 Redis 代替。
- 基础设施验证脚本真实重启容器并检查数据持久化。
- CI 默认质量任务不依赖外部服务；真实集成测试通过独立的 GitCode `workflow_dispatch` 工作流或本地脚本执行，并记录实际结果。

## 后果

- 测试更慢但可信。
- 需要本机 MySQL 服务与 WSL2 基础设施处于运行状态。
- 任何测试失败都必须定位真实原因，不得改为 Mock 绕过。

## 备选方案

- Mock 数据库/Redis：违反基线。
- Testcontainers：Windows + WSL2 Docker 组合增加复杂度，M0 不采用；后续可评估。
