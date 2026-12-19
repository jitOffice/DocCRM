# CI 指南（GitCode / AtomGit Action）

## 1. 平台与文件位置

远端仓库为 GitCode（`gitcode.com`），CI 使用 AtomGit Action，工作流文件必须位于：

```text
.gitcode/workflows/
```

本仓库包含：

| 文件                                 | 触发                     | 用途                                             |
| ------------------------------------ | ------------------------ | ------------------------------------------------ |
| `.gitcode/workflows/ci.yml`          | push/PR 到 `main`        | 格式、Lint、TypeScript、单元测试、构建、安全扫描 |
| `.gitcode/workflows/integration.yml` | 手动 `workflow_dispatch` | 启动 MySQL/Redis/FalkorDB 容器，执行真实集成测试 |

未修改 Git 远端，也未执行 push。

## 2. 默认 CI 流程

`ci.yml` 使用 `ubuntu-latest`、Node.js 24（AtomGit `setup-nodejs`）和 pnpm 9.15.9：

1. `pnpm install --frozen-lockfile`
2. `pnpm format:check`
3. `pnpm lint`
4. `pnpm typecheck`
5. `pnpm test`
6. `pnpm build`
7. `pnpm security:audit`

任何一步失败都会使工作流失败，并保留具体命令输出，不使用 `continue-on-error`、不跳过测试、不关闭类型检查。

### 安全扫描策略

- `pnpm audit --prod --audit-level high`：生产依赖不得出现 high/critical。
- `pnpm audit --audit-level critical`：全仓库不得出现 critical。
- 全仓库仍存在 1 个 Vite 5 开发服务器 high 告警（`GHSA-587h-7wmj-h5pm` / `CVE-2026-112942`）。M0.1 已通过阻断 `/__open-in-editor`、`allowedHosts`、回环绑定和 `server.fs.strict` 缓解；正式修复需升级 Vite 6.4.6，见 [ADR-0010](decisions/ADR-0010-vite-launch-editor-mitigation.md)。
- 其余 moderate/low 告警在测试报告中列出，不隐藏。
- 新增 `pnpm security:check`，用于本机检查 Redis/FalkorDB 回环监听、LAN 隔离、Vite 端点和 API 安全响应头。CI 不依赖本机 WSL 服务，因此该脚本在本地回归中执行。

## 3. 集成测试工作流

`integration.yml` 是手动工作流，执行：

1. `docker run` 启动：
   - `mysql:8.4.13`（数据库 `doccrm_test`，用户 `doccrm`）
   - `redis:7.4.12-bookworm`（密码保护）
   - `falkordb/falkordb-server:v4.22.3`（宿主机 6380）
2. 等待三者健康。
3. Node 24 + pnpm 9.15.9。
4. `pnpm install --frozen-lockfile`。
5. `pnpm db:migrate`。
6. `pnpm test:integration`。

工作流中的密码是 **一次性 CI 测试容器的临时值**，不是任何开发/生产密钥。真实密钥只存在于本地 `.env`（已忽略）。

### 触发方式

在 GitCode 仓库页面进入 **流水线 / Actions**，选择 `DocCRM Integration`，点击手动运行。该工作流不会在 push 时自动执行，避免在无 Docker 能力的默认 Runner 上产生假失败。

如果托管 Runner 不支持 Docker，请使用自托管 Runner（已安装 Docker Engine），或直接在 Windows + WSL2 开发机执行：

```powershell
pnpm infra:up
pnpm test:integration
pnpm verify:migrations
```

## 4. 本地 CI 等价命令

完整质量门禁（不依赖 MySQL/Redis/FalkorDB）：

```powershell
pnpm ci
```

等价于：

```powershell
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm security:audit
```

完整回归（依赖本机 MySQL 8.4.13 与 WSL2 基础设施）：

```powershell
pnpm infra:up
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/ci.ps1 -WithIntegration
```

`-WithIntegration` 额外执行：

- `pnpm test:integration`（19 项真实集成测试）
- `scripts/verify-migrations.ps1`（up → down → up）

## 5. 失败原因定位

| 失败步骤                         | 常见原因                             | 处理                                                      |
| -------------------------------- | ------------------------------------ | --------------------------------------------------------- |
| `pnpm install --frozen-lockfile` | lockfile 与 package.json 不一致      | 本地运行 `pnpm install` 并提交更新后的 lockfile（需授权） |
| `format:check`                   | 未运行 Prettier                      | `pnpm format` 后重试                                      |
| `lint`                           | ESLint 错误/警告                     | `pnpm lint:fix` 后人工修复剩余问题                        |
| `typecheck`                      | 类型错误                             | 根据 `tsc` 输出修复，禁止 `any` 兜底关闭检查              |
| `test`                           | 单元测试失败                         | 修复代码或测试，禁止跳过                                  |
| `build`                          | 构建错误                             | 本地复现并修复                                            |
| `security:audit`                 | 生产 high/critical 或全仓库 critical | 评估补丁版本，新增 ADR 后使用 override，禁止降低阈值      |
| 集成测试                         | 服务未就绪、迁移未执行、密码不一致   | 查看容器日志、检查 `.env`、先运行迁移                     |

## 6. 当前状态

由于本阶段明确禁止 commit/push，CI 工作流文件已创建并在本地完成等价验证，但尚未在 GitCode 远端实际触发。远端首次运行结果应由项目负责人推送后确认。
