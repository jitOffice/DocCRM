# ADR-0003：JWT Access Token + HttpOnly Refresh Cookie

- 状态：Accepted
- 日期：2026-11-13

## 背景

M0 必须提供真实登录、刷新、登出、当前用户查询，并满足 Refresh Token 可撤销、不明文持久化、轮换与重放防护。前端令牌存储必须降低 XSS 风险。

## 决策

- Access Token：HS256 JWT，15 分钟，放在 `Authorization: Bearer`，前端仅保存在内存。
- Refresh Token：48 字节随机不透明令牌，7 天，仅通过 `HttpOnly; SameSite=Lax; Path=/api/v1/auth` Cookie 传递。
- 服务端只保存 `HMAC-SHA256(pepper, token)` 的十六进制哈希；数据库字段 `char(64)`。
- 刷新执行一次性轮换：旧令牌撤销，新令牌写入同一 `family_id`；旧令牌重放撤销整个 family。
- 刷新接口额外校验 `Origin`/`Referer` 白名单与 `Sec-Fetch-Site`，防止 `SameSite` 配置错误或同 site 场景下的 Refresh CSRF。
- 认证响应使用 `Cache-Control: no-store`，Cookie 为 host-only，Path 限定 `/api/v1/auth`。
- 登出撤销用户全部 Refresh Token，并将当前 Access Token `jti` 写入 Redis 拒绝列表，TTL 为剩余寿命。
- 登录限流使用 Redis，key 为 IP + email 哈希，默认窗口 15 分钟、5 次失败。

### 可用性取舍

- Redis 不可用时，登录限流与 Access Token 拒绝列表检查 fail-open，并写警告日志；数据库层面的 Refresh Token 撤销仍然生效。
- 该取舍避免 Redis 故障导致整个系统无法登录，但登出后的 Access Token 在 Redis 恢复前可能继续有效至自然过期。生产环境应监控 Redis 可用性。

## 后果

- XSS 无法直接读取 Refresh Token；CSRF 由 SameSite=Lax + Bearer 保护的主要状态变更路径缓解。
- 前端页面刷新需要通过 `/auth/refresh` 恢复会话。
- 需要 HTTPS + `AUTH_COOKIE_SECURE=true` 才能发挥完整安全性。

## 备选方案

- Refresh Token 放 localStorage：XSS 风险高，拒绝。
- 纯无状态 Refresh JWT：无法可靠撤销/轮换，拒绝。
