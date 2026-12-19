# Windows + WSL2 部署与启动

## 1. 环境矩阵

| 组件           | 基线                        | 本机验证                           |
| -------------- | --------------------------- | ---------------------------------- |
| Windows        | Windows 10                  | Windows 10                         |
| Node.js        | 24.22.1                     | 24.22.1                            |
| pnpm           | 9.15.9                      | 9.15.9                             |
| Git            | 2.56.0                      | 2.56.0                             |
| MySQL          | 8.4.13                      | 8.4.13（Windows 服务 `MySQL84`）   |
| WSL2           | Ubuntu 26.04                | Ubuntu 26.04                       |
| Docker Engine  | 固定版本由镜像锁定          | 29.9.3                             |
| Docker Compose | 固定版本由 Compose 文件锁定 | v5.7.1                             |
| Redis          | 7.4.12                      | `redis:7.4.12-bookworm`            |
| FalkorDB       | 4.22.3                      | `falkordb/falkordb-server:v4.22.3` |

MySQL 必须使用 Windows 本机服务，不启动 MySQL Docker 容器。

## 2. 目录与端口

```text
D:\AICRM
├── apps\api             NestJS API（3000）
├── apps\web             Vite 前端（5173）
├── infra\docker         Compose（Redis 6379 / FalkorDB 6380）
├── scripts              环境与验证脚本
└── docs                 文档
```

| 服务     | 监听                           | 说明                                 |
| -------- | ------------------------------ | ------------------------------------ |
| MySQL    | `127.0.0.1:3306`               | Windows 服务                         |
| Redis    | `127.0.0.1:6379`               | WSL2 Docker 映射到 Windows localhost |
| FalkorDB | `127.0.0.1:6380` → 容器 `6379` | WSL2 Docker 映射                     |
| API      | `0.0.0.0:3000`                 | Node 进程                            |
| Web      | `127.0.0.1:5173`               | Vite 开发服务器                      |

Docker Compose 将端口绑定到 WSL2 的 `0.0.0.0`，Windows 通过 WSL2 localhost 转发访问。WSL NAT 网络不会把这些端口直接暴露到外部局域网；仍建议在 Windows 防火墙中限制入站。

## 3. 首次部署步骤

### 3.1 安装依赖

```powershell
cd D:\AICRM
pnpm install
```

要求 Node 24.x、pnpm 9.15.9。`corepack enable` 可用于启用 packageManager 指定的 pnpm。

### 3.2 准备环境变量

```powershell
Copy-Item .env.example .env
Copy-Item infra/docker/.env.example infra/docker/.env
```

生成强随机值：

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

写入：

- 根 `.env`：数据库、Redis、FalkorDB、JWT、Refresh Pepper、种子管理员。
- `infra/docker/.env`：Redis 与 FalkorDB 密码（必须与根 `.env` 一致）。

`.env` 与 `infra/docker/.env` 均在 `.gitignore` 中，不得提交。

### 3.3 启动 WSL2 基础设施

```powershell
pnpm infra:up
pnpm infra:ps
pnpm infra:verify
```

`infra:up` 使用仓库内 `infra/docker/docker-compose.yml`，项目名 `doccrm-infra`，命名卷：

- `doccrm_redis_data`
- `doccrm_falkordb_data`

`infra:verify` 会：

1. 等待 healthy。
2. 验证 Redis `PING`、FalkorDB `PING`。
3. 执行 `GRAPH.QUERY` 基本查询。
4. 写入 Redis key 与 FalkorDB 节点，重启容器后读取。
5. 清理验证数据，保留命名卷。
6. 从 Windows 测试 `127.0.0.1:6379/6380`。

如果 WSL 因空闲退出导致 localhost 转发短暂不可用，重新执行 `pnpm infra:up`。不要使用 Windows 原生 Redis 替代 WSL2 Redis。

### 3.4 初始化 MySQL

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/setup-mysql.ps1 -RootPassword '<MySQL root 密码>'
```

脚本读取根 `.env` 的 `DB_USERNAME` / `DB_PASSWORD`，创建：

- `doccrm_dev`
- `doccrm_test`
- `doccrm_migration_test`

以及专用用户。不会修改其他项目数据库。

### 3.5 执行 Migration 与种子

```powershell
pnpm db:migrate
pnpm db:seed
pnpm verify:migrations
```

### 3.6 启动应用

```powershell
pnpm dev
```

生产构建：

```powershell
pnpm build
```

产物：

- `apps/api/dist`：NestJS 编译输出，`node dist/main.js` 启动（工作目录 `apps/api`）。
- `apps/web/dist`：Vite 静态资源。

## 4. 服务管理命令

```powershell
pnpm infra:up       # 启动并等待健康
pnpm infra:down     # 停止容器，保留命名卷
pnpm infra:ps       # 查看容器与卷
pnpm infra:logs     # 查看最近 200 行
pnpm infra:verify   # 连接、查询、重启持久化验证
```

直接查看容器：

```powershell
wsl -d Ubuntu -- docker ps
wsl -d Ubuntu -- docker compose -f /mnt/d/AICRM/infra/docker/docker-compose.yml --env-file /mnt/d/AICRM/infra/docker/.env ps
```

**禁止**执行 `docker compose down -v`、`docker volume rm doccrm_redis_data doccrm_falkordb_data` 或删除 `/var/lib/docker`。

## 5. Windows 与 WSL2 网络

- Docker Compose 绑定 `0.0.0.0:6379` / `0.0.0.0:6380`。
- WSL2 的 localhost 转发在 WSL 运行期间将 Windows `127.0.0.1` 映射到 WSL2。
- `pnpm infra:verify` 会在 Windows 侧执行 TCP 连接检查。
- 如果 `127.0.0.1` 不可达：
  1. 执行 `wsl -d Ubuntu -- hostname -I` 获取 WSL2 IP。
  2. 测试 `<WSL2-IP>:6379/6380`。
  3. 保持一个 WSL 会话运行，或重新执行 `pnpm infra:up`。
  4. 不要通过安装 Windows 原生 Redis 绕过。

如需固定 WSL IP 或端口代理，请由项目负责人明确授权后使用 `netsh interface portproxy`；本基线不依赖该配置。

## 6. 环境变量

完整示例见根 `.env.example`。关键项：

| 变量                                                           | 说明                                |
| -------------------------------------------------------------- | ----------------------------------- |
| `DB_HOST/DB_PORT/DB_USERNAME/DB_PASSWORD/DB_DATABASE`          | MySQL 连接                          |
| `REDIS_HOST/REDIS_PORT/REDIS_PASSWORD/REDIS_DB`                | Redis 连接                          |
| `FALKORDB_HOST/FALKORDB_PORT/FALKORDB_PASSWORD/FALKORDB_GRAPH` | FalkorDB 连接                       |
| `JWT_ACCESS_SECRET`                                            | Access JWT 密钥，≥32 字符           |
| `REFRESH_TOKEN_PEPPER`                                         | Refresh Token HMAC pepper，≥32 字符 |
| `AUTH_COOKIE_SECURE`                                           | 生产必须 `true`                     |
| `CORS_ORIGINS`                                                 | 允许的前端来源，逗号分隔            |
| `SWAGGER_ENABLED`                                              | 是否启用 Swagger                    |
| `SEED_ADMIN_*`                                                 | 仅供 `pnpm db:seed`                 |
| `VITE_API_BASE_URL`                                            | 前端 API 基址，默认 `/api/v1`       |

NestJS 从根 `.env` 读取；Vite `envDir` 指向仓库根，只暴露 `VITE_` 前缀变量。

## 7. 生产部署要点

M0 只交付工程基线，不包含生产部署编排。进入部署阶段时必须补充：

- HTTPS 反向代理（Nginx/Caddy）与证书。
- API 与 Web 同源部署，或将 `VITE_API_BASE_URL` 指向 API 域名，并正确设置 CORS/Cookie Domain。
- 生产 `NODE_ENV=production`、`AUTH_COOKIE_SECURE=true`。
- 数据库备份、监控、日志采集与告警。
- Redis AOF 持久化监控、FalkorDB 备份。
- 以非 root 用户运行 Node 进程。
- 禁止使用示例密钥；应用会拒绝包含 `change-me` 的生产密钥。

## 8. 验证清单

```powershell
pnpm preflight               # 本机版本、.env、端口
pnpm security:check          # 回环监听、LAN 隔离、Vite 端点、API 安全头
pnpm infra:verify            # Redis/Falkor 连接 + 未认证拒绝 + 重启持久化 + Windows 连通
pnpm verify:migrations       # up -> down -> up
pnpm test:integration        # 真实 MySQL/Redis/Falkor 集成测试
pnpm build                   # 前后端生产构建
```

预期结果见 [M0 测试报告](../testing/test-report.md)。

## 9. M0.1 网络安全结论

- Windows 侧 `wslrelay` 仅在 `127.0.0.1:6379/6380` 监听；WLAN/WSL 主机接口上的 6379/6380 均不可达。
- Windows 防火墙 Domain/Private/Public 均为 ON，无 6379/6380/3306/3000 的入站允许规则。
- WSL vEthernet 转发关闭，无 NetNat，Windows 无 Docker 子网路由；局域网无法路由到容器 IP。
- Redis/FalkorDB 启用密码，未认证访问返回 `NOAUTH`；AOF 持久化，重启后数据保留。
- 存在其他项目预置的 5173 防火墙允许规则；DocCRM Vite 仅监听 `127.0.0.1`，未受影响。不要修改该规则，除非对应项目负责人确认。
- MySQL 监听所有接口但受防火墙默认阻止；后续可在确认其他项目不受影响后收紧 `bind-address`。
- 详细证据见 [M0.1 安全收口报告](../security/m0.1-security-review.md)。
