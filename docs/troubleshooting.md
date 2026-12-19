# 故障排查

## 1. 环境预检

```powershell
pnpm preflight
```

检查 Node/pnpm/Git、根 `.env`、`infra/docker/.env`、3306/6379/6380 端口。

## 2. WSL2 与 Docker

### 容器未启动

```powershell
pnpm infra:up
pnpm infra:ps
pnpm infra:logs
```

### `permission denied` 访问 Docker

确认 WSL 用户已加入 docker 组：

```powershell
wsl -d Ubuntu -u root -- usermod -aG docker doccrm
```

重新打开 WSL 会话后生效。脚本默认通过 `wsl -d Ubuntu --` 执行，必要时可加 `-u root`。

### Windows 访问 127.0.0.1:6379/6380 失败

1. 确认 WSL 正在运行：

   ```powershell
   wsl -l -v
   wsl -d Ubuntu -- hostname -I
   ```

2. 测试 WSL2 IP：

   ```powershell
   Test-NetConnection <WSL2-IP> -Port 6379
   Test-NetConnection <WSL2-IP> -Port 6380
   ```

3. WSL 空闲退出会导致 localhost 转发短暂失效；重新执行 `pnpm infra:up` 并等待健康检查。

4. 检查容器端口映射：

   ```powershell
   wsl -d Ubuntu -- docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
   ```

预期 `0.0.0.0:6379->6379/tcp`、`0.0.0.0:6380->6379/tcp`。

5. 禁止安装 Windows 原生 Redis 替代 WSL2 Redis。

### Redis `WRONGPASS`

根 `.env` 与 `infra/docker/.env` 的 `REDIS_PASSWORD` 必须一致。修改后重启：

```powershell
pnpm infra:down
pnpm infra:up
```

### FalkorDB 连接失败

FalkorDB 宿主机端口是 **6380**，容器内是 6379。检查：

```powershell
wsl -d Ubuntu -- docker exec doccrm-falkordb sh -c "REDISCLI_AUTH=`$FALKORDB_PASSWORD redis-cli PING"
```

Windows PowerShell 的引号转义容易出错，推荐使用 `pnpm infra:verify`。

## 3. MySQL

### 服务未运行

```powershell
Get-Service MySQL84
Start-Service MySQL84
```

### 专用用户无法登录

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/setup-mysql.ps1 -RootPassword '<root 密码>'
```

脚本会重建/更新 `doccrm` 用户密码并授予三个 DocCRM 数据库权限。

### 表不存在

```powershell
pnpm db:migrate
pnpm db:show
```

### Migration 状态异常

只允许在专用验证库执行回滚验证：

```powershell
pnpm verify:migrations
```

不要在 `doccrm_dev` 上随意 `db:revert`，除非明确知道会丢失哪些结构。

## 4. API 启动

### 环境变量校验失败

API 启动时会用 Joi 校验所有必需变量。常见原因：

- `DB_PASSWORD`、`REDIS_PASSWORD`、`FALKORDB_PASSWORD` 未配置。
- `JWT_ACCESS_SECRET`、`REFRESH_TOKEN_PEPPER` 少于 32 字符。
- `SEED_ADMIN_EMAIL` 不是合法邮箱（`.local` 会被 Joi 拒绝，使用 `.com` 等）。
- 生产环境仍使用 `change-me` 占位密钥，或 `AUTH_COOKIE_SECURE=false`。

### 端口 3000 被占用

```powershell
Get-NetTCPConnection -LocalPort 3000 -State Listen
Stop-Process -Id <PID>
```

### Redis/FalkorDB 启动时警告但 API 仍启动

M0 设计允许 API 在 Redis/FalkorDB 暂不可用时启动，相关客户端会自动重连。健康检查会显示 `degraded`，修复基础设施后无需重启 API。

### 登录成功但刷新失败

- Cookie 仅下发到 `/api/v1/auth`；确认请求路径正确。
- 浏览器需要允许 localhost Cookie。
- 前端开发服务器必须使用 Vite 代理（`/api` → 3000），否则需要正确配置 CORS 与 `VITE_API_BASE_URL`。
- 生产环境必须 HTTPS + `AUTH_COOKIE_SECURE=true`。

### Swagger 无法访问

- 确认 `SWAGGER_ENABLED=true`。
- `/api/docs` 是 Swagger UI；`/api-json` 是 OpenAPI JSON。
- 健康检查不在 `/api/v1` 下。

### 刷新接口返回 403 / 40300

M0.1 起 `/api/v1/auth/refresh` 会校验 `Origin`/`Referer`：

- 浏览器来源必须出现在 `CORS_ORIGINS` 中。
- 无 Origin 但 `Sec-Fetch-Site: cross-site` 会被拒绝。
- 反向代理部署时，确保前端实际 Origin 配置在 `CORS_ORIGINS`，不要使用 `*`。
- 非浏览器客户端（curl、服务端调用）无 Origin 时允许。

### Vite `/__open-in-editor` 返回 404

这是 M0.1 的预期安全行为。Vite 5.4.21 命中的 launch-editor 高危公告通过阻断该端点缓解；不要移除此插件。正式修复需按 [ADR-0010](decisions/ADR-0010-vite-launch-editor-mitigation.md) 升级 Vite 6.4.6。

### Vite 返回 403

检查 Host 头。M0.1 限制 `allowedHosts` 为 `127.0.0.1`/`localhost`；请使用 `http://127.0.0.1:5173` 或 `http://localhost:5173` 访问。

## 5. 日志

默认日志目录：`apps/api/logs/api.log`（以 `apps/api` 为工作目录启动时），同时输出控制台。

```powershell
Get-Content apps\api\logs\api.log -Tail 100
```

日志中的 `traceId` 与响应头 `x-trace-id`、响应体 `traceId` 一致。敏感字段会显示为 `[REDACTED]`。

## 6. 测试

### 集成测试失败

1. 确认 `doccrm_test` 存在（`scripts/setup-mysql.ps1`）。
2. 确认 Redis DB 1 可用：`pnpm infra:verify`。
3. 确认 FalkorDB 6380 可用。
4. 执行 `pnpm db:migrate` 后再运行 `pnpm test:integration`。
5. 不要修改测试为 Mock 来绕过失败。

### 单元测试通过但构建失败

`pnpm typecheck` 与 `pnpm build` 使用不同 tsconfig，先运行 `pnpm typecheck` 查看完整类型错误。

## 7. 安全扫描

```powershell
pnpm audit --prod --audit-level high   # 生产依赖门禁
pnpm audit --audit-level critical      # 全仓库 critical 门禁
pnpm audit                             # 完整报告
```

当前已知：Vite 5 开发服务器有 1 个 high 版本级告警（`GHSA-587h-7wmj-h5pm` / `CVE-2026-112942`）。M0.1 已通过阻断 `/__open-in-editor`、`allowedHosts`、回环绑定与 `server.fs.strict` 缓解；正式修复需按 [ADR-0010](decisions/ADR-0010-vite-launch-editor-mitigation.md) 升级 Vite 6.4.6。禁止通过降低阈值或添加 `--ignore` 伪造通过。

## 8. 前端构建体积告警

当前 TDesign 全量引入导致 Vite 提示主 chunk >500 kB。这是已知优化项，不影响构建成功；后续可在不更换 UI 库的前提下引入按需加载。
