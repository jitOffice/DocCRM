# 技术决策记录（ADR）

| 编号                                                  | 标题                                        | 状态                |
| ----------------------------------------------------- | ------------------------------------------- | ------------------- |
| [ADR-0001](ADR-0001-monorepo-pnpm.md)                 | pnpm Monorepo 与共享契约包                  | Accepted            |
| [ADR-0002](ADR-0002-bull-vs-bullmq.md)                | 异步队列选择 Bull 4.x                       | Accepted            |
| [ADR-0003](ADR-0003-auth-token-model.md)              | JWT Access Token + HttpOnly Refresh Cookie  | Accepted            |
| [ADR-0004](ADR-0004-argon2id.md)                      | Argon2id 密码哈希实现                       | Accepted            |
| [ADR-0005](ADR-0005-typeorm-migrations.md)            | TypeORM Migration 与禁用 synchronize        | Accepted            |
| [ADR-0006](ADR-0006-wsl2-infra.md)                    | WSL2 Docker 基础设施与 Windows 连通         | Accepted            |
| [ADR-0007](ADR-0007-tdesign-frontend.md)              | TDesign Vue Next 前端基线                   | Accepted            |
| [ADR-0008](ADR-0008-dependency-security.md)           | 依赖安全覆盖与冻结工具链风险                | Accepted with risk  |
| [ADR-0009](ADR-0009-real-infra-tests.md)              | 真实基础设施测试策略                        | Accepted            |
| [ADR-0010](ADR-0010-vite-launch-editor-mitigation.md) | Vite 5 launch-editor 高危漏洞缓解与升级方案 | Mitigated with risk |

[ADR-0011：CRM 核心与权限边界](ADR-0011-crm-core.md)；[ADR-0012：独立财务角色与核销规则](ADR-0012-financial-permissions-and-ledger.md)。

[ADR-0013：事务通知与当前授权过滤](ADR-0013-private-notifications.md)。

所有决策以《DocCRM 项目开发实施基线 V1.0》（2026-11-12）和原始 PRD 为前提；任何后续变更必须新增 ADR，不得私自更换冻结技术栈。
