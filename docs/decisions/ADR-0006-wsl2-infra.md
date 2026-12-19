# ADR-0006：WSL2 Docker 基础设施与 Windows 连通

- 状态：Accepted
- 日期：2026-11-13

## 背景

基线要求 Redis 7.4.12 与 FalkorDB 4.22.3 必须运行在 WSL2 Ubuntu 的 Docker 中，MySQL 使用 Windows 本机服务。Windows 开发进程需要访问 WSL2 中的 Redis/FalkorDB。

## 决策

- 镜像固定：
  - `redis:7.4.12-bookworm`
  - `falkordb/falkordb-server:v4.22.3`
- 项目名 `doccrm-infra`，命名卷：
  - `doccrm_redis_data`
  - `doccrm_falkordb_data`
- 端口：
  - Redis `0.0.0.0:6379:6379`
  - FalkorDB `0.0.0.0:6380:6379`
- 数据持久化：
  - Redis `--appendonly yes --appendfsync everysec`
  - FalkorDB `--appendonly yes --appendfsync everysec`
- 健康检查使用 `REDISCLI_AUTH` + `redis-cli ping`。
- 密码来自 `infra/docker/.env`，不写入 Compose 文件或 Git。
- 绑定 `0.0.0.0` 以允许 WSL2 localhost 转发；WSL NAT 默认不向外部局域网暴露。若 Windows localhost 转发暂不可用，先获取 WSL2 IP 诊断，禁止用 Windows 原生 Redis 替代。
- 实际验证包含：PING、Cypher 查询、重启后数据持久化、Windows TCP 连通。

## 后果

- 不依赖 Windows 原生 Redis/Neo4j。
- WSL 空闲退出后 localhost 转发可能短暂失效，需要重新启动基础设施。
- FalkorDB 的宿主机端口是 6380，容器内仍为 6379。

## 备选方案

- Windows 原生 Redis：明确禁止。
- Neo4j/LadybugDB：明确禁止。
- MySQL 容器：基线禁止，使用 Windows 服务。
