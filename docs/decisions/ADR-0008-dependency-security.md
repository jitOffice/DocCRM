# ADR-0008：依赖安全覆盖与冻结工具链风险

- 状态：Accepted with risk
- 日期：2026-11-13

## 背景

`pnpm audit` 在冻结的 NestJS 10、Vite 5、TypeORM 0.3 工具链下报告了传递依赖漏洞。基线禁止擅自升级整个技术体系，但要求依赖安全扫描且不得伪造通过。

## 决策

- 对可兼容的传递依赖添加 pnpm overrides，锁定到已修复版本：
  - `multer@2.5.0`（Nest platform-express 运行时）
  - `body-parser@1.20.9`（Express 4 运行时）
  - `lodash@4.18.1`（Nest config/swagger 运行时）
  - `js-yaml@4.3.2`（Swagger 运行时）
  - `glob@10.5.0`、`picomatch@4.0.7`、`tmp@0.2.7`（Nest CLI 开发链）
  - `tinypool@2.2.0`（Vitest 开发链）
- 将 Vitest 从 2.1.9 升至 3.2.7（不属于冻结技术栈；仍配合 Vite 5 使用）。
- 安全门禁：
  - `pnpm audit --prod --audit-level high`：生产依赖 high/critical 必须为 0。
  - `pnpm audit --audit-level critical`：全仓库 critical 必须为 0。
- 当前全仓库仍有 1 个 **Vite 5 开发服务器 high** 告警，修复版本要求 Vite ≥6.4.4；升级 Vite 6/7 会违反 Vite 5 冻结基线，因此记录为已接受风险：
  - 公告：`GHSA-587h-7wmj-h5pm` / `CVE-2026-112942`（launch-editor Windows 路径检查绕过）。
  - M0.1 已通过 Vite 插件阻断 `/__open-in-editor`、限制 `allowedHosts`、绑定 `127.0.0.1`、启用 `server.fs.strict` 降低风险；详见 [ADR-0010](ADR-0010-vite-launch-editor-mitigation.md)。
  - 依赖扫描仍按版本报告 high；正式修复需升级到 Vite 6.4.6，等待负责人授权。
  - 在后续获得技术决策授权后升级 Vite，并执行完整回归。
- 其余 moderate/low 传递依赖告警记录在测试报告中，不隐藏。

## 后果

- 生产依赖无 high/critical；全仓库无 critical。
- 不能声称“零漏洞”；文档明确剩余风险与原因。
- 任何 override 升级都必须重新执行 `pnpm test`、`pnpm build`、`pnpm test:integration` 和安全扫描。

## 备选方案

- 升级 NestJS/Vite 大版本：违反冻结基线，未获授权。
- 降低 audit 阈值或忽略扫描：等同于伪造通过，禁止。
