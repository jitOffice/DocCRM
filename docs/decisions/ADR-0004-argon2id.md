# ADR-0004：Argon2id 密码哈希实现

- 状态：Accepted
- 日期：2026-11-13

## 背景

基线建议使用 Argon2id。Windows 10 + Node.js 24 环境下，原生 `argon2` 包可能缺少对应 ABI 预编译产物，构建工具链不可控。

## 决策

- 使用 `@node-rs/argon2` 2.2.2（Rust + napi-rs 预编译二进制）。
- 算法固定 `Argon2id`，参数：
  - `memoryCost = 19456` KiB（约 19 MiB）
  - `timeCost = 2`
  - `parallelism = 1`
  - `outputLen = 32`
- 未知用户登录执行 dummy Argon2 校验，降低账号枚举的时序差异。
- 密码哈希不返回前端，不写日志。

## 后果

- 在 Windows/Node 24 上无需本地 C++ 编译即可安装。
- 哈希参数可在未来通过 ADR 调整；调整时需要重新哈希或登录时渐进升级策略。
- 单元测试验证哈希前缀为 `$argon2id$`。

## 备选方案

- `argon2` 原生包：安装/编译风险较高。
- bcrypt/scrypt：不满足基线对 Argon2id 的建议。
