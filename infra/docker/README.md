# WSL2 基础设施（Redis + FalkorDB）

## 服务

| 服务     | 镜像                               | 容器              | 宿主机端口 | 容器端口 |
| -------- | ---------------------------------- | ----------------- | ---------- | -------- |
| Redis    | `redis:7.4.12-bookworm`            | `doccrm-redis`    | 6379       | 6379     |
| FalkorDB | `falkordb/falkordb-server:v4.22.3` | `doccrm-falkordb` | 6380       | 6379     |

项目名：`doccrm-infra`。

## 命名卷

- `doccrm_redis_data` → `/data`
- `doccrm_falkordb_data` → `/var/lib/falkordb/data`

命名卷用于跨容器重启/重建保留数据。**不要删除卷**，除非项目负责人明确授权并已备份。

## 配置

1. 复制环境变量模板：

   ```powershell
   Copy-Item infra/docker/.env.example infra/docker/.env
   ```

2. 填写强随机密码：

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```

   `REDIS_PASSWORD`、`FALKORDB_PASSWORD` 必须与根 `.env` 一致。

3. 启动：

   ```powershell
   pnpm infra:up
   ```

4. 状态/日志：

   ```powershell
   pnpm infra:ps
   pnpm infra:logs
   ```

5. 停止（保留卷）：

   ```powershell
   pnpm infra:down
   ```

6. 完整验证：

   ```powershell
   pnpm infra:verify
   ```

## 持久化

- Redis：AOF `appendonly yes`，`appendfsync everysec`。
- FalkorDB：同样启用 AOF。
- `infra:verify` 会写入测试 key/节点，重启容器后读取并校验，再清理验证数据；命名卷保持不变。

## 网络

Compose 暴露 `0.0.0.0`，WSL2 通过 NAT 与 Windows localhost 转发访问。Windows 侧 `pnpm infra:verify` 会检查 `127.0.0.1:6379` 与 `127.0.0.1:6380`。

如果 localhost 转发失效，见 [故障排查](../../docs/troubleshooting.md)。

## 安全

- 密码只存在于本地 `infra/docker/.env`（Git 忽略）。
- 容器启用 `no-new-privileges`。
- 日志滚动：10 MB × 3。
- 不在 Compose 中硬编码密码。
- 不使用 Windows 原生 Redis，不使用 Neo4j 替代 FalkorDB。

## 直接命令

```powershell
wsl -d Ubuntu -- docker compose -f /mnt/d/AICRM/infra/docker/docker-compose.yml --env-file /mnt/d/AICRM/infra/docker/.env ps
wsl -d Ubuntu -- docker compose -f /mnt/d/AICRM/infra/docker/docker-compose.yml --env-file /mnt/d/AICRM/infra/docker/.env logs --tail=200
```
