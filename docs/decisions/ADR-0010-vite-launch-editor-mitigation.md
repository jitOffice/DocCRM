# ADR-0010：Vite 5 launch-editor 高危漏洞的缓解与升级方案

- 状态：Mitigated with risk（未升级 Vite 主版本）
- 日期：2026-11-13
- 关联：ADR-0008、M0.1 安全收口

## 背景

M0.1 依赖审计发现 Vite 5.4.21 命中高危公告：

| 项目     | 值                                                                                                                               |
| -------- | -------------------------------------------------------------------------------------------------------------------------------- |
| GHSA     | `GHSA-587h-7wmj-h5pm`                                                                                                            |
| CVE      | `CVE-2026-112942`                                                                                                                |
| 严重级别 | High（CVSS 3.1 8.8）                                                                                                             |
| 受影响   | Vite `<=6.4.3`                                                                                                                   |
| 修复版本 | Vite `>=6.4.4`                                                                                                                   |
| 根因     | 捆绑的 `launch-editor` 对 Windows 路径的 `fs.existsSync()` 检查可被 `\\..:line:column` 绕过，结合 `%` 转义问题可导致 OS 命令注入 |
| 触发面   | Vite 开发服务器 `/__open-in-editor` 端点，仅 Windows 受影响                                                                      |

Vite 5 已停止安全维护：5.x 最新版本为 `5.4.21`，没有 5.x 修复版本。

## 决策

不直接升级 Vite 6/7（遵循 M0.1 指令与冻结基线），实施低风险防护：

1. Vite 仅绑定 `127.0.0.1`。
2. 显式设置 `server.allowedHosts = ['127.0.0.1', 'localhost']`，阻断恶意 Host/DNS rebinding。
3. 显式设置 `server.fs.strict = true`。
4. 添加 Vite 插件，在 Vite 内部中间件之前将 `/__open-in-editor` 请求直接返回 `404`，彻底移除该漏洞触发端点。项目不使用“在编辑器中打开”功能。
5. 继续保持 Vite 作为开发依赖，不进入生产运行时。

实际验证：

```text
GET http://127.0.0.1:5173/__open-in-editor?... -> 404 Not Found
GET http://127.0.0.1:5173/login -> 200
Host: evil.example -> 403
```

## 未实施的升级方案（需负责人授权）

推荐升级到 **Vite 6.4.6**（6.4.4 为最低修复版本，6.4.6 为当前 6.x 最新）：

- `vite`: `5.4.21` → `6.4.6`
- `@vitejs/plugin-vue`: 保持 `5.2.4` 即可；其 peer dependency 为 `vite ^5.0.0 || ^6.0.0`
- `vitest`: 保持 `3.2.7`；其 Vite 依赖范围为 `^5.0.0 || ^6.0.0 || ^7.0.0-0`
- Vue `3.5.45`、TDesign `1.20.11` 与 Vite 版本无直接耦合（TDesign peer 仅要求 Vue ≥3.1）
- Node.js 24.22.1 满足 Vite 6 的 `^18 || ^20 || >=22` 引擎要求

### 升级测试方案

1. 在独立分支修改 `apps/web/package.json` 的 Vite 版本，执行 `pnpm install`，检查 lockfile 只发生预期变化。
2. `pnpm audit` 确认 Vite 高危/中危公告消失。
3. `pnpm --filter @doccrm/web typecheck`。
4. `pnpm --filter @doccrm/web test`。
5. `pnpm --filter @doccrm/web build`，对比构建产物和 chunk 体积。
6. `pnpm dev` 浏览器验证：登录、刷新、登出、工作台、404、HMR、1280px/1440px 布局。
7. `pnpm test:integration` 确认后端未受影响。
8. 检查 Vite 6 迁移项：Sass legacy API、`import.meta.glob` 负向匹配、SSR 选项；当前项目只使用基础 Vue SPA 配置，预计影响低。
9. 若任一步失败，回滚 `package.json` 与 lockfile，不强行升级。

## 后果

- 高危漏洞的触发端点已在当前开发服务器中移除，并叠加 loopback + Host 白名单 + fs strict 防护。
- 依赖扫描仍会按版本报告 1 个 Vite high 和若干 moderate/low；这是版本层面的剩余风险，不能声称“零漏洞”。
- 正式升级前，Vite 仅用于本机开发，不暴露到局域网；生产静态资源由 `vite build` 产出，不运行开发服务器。
- 升级到 Vite 6.4.6 后应新增/更新 ADR，并重新执行完整回归。

## 备选方案

- 直接升级 Vite 6/7：需要负责人明确授权，且必须先完成回归，未在 M0.1 实施。
- 降低审计阈值或忽略公告：禁止。
- `pnpm patch` 修改 Vite 捆绑代码：不可维护、审计仍报告，不采用。
