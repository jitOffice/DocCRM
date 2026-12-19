# M2 JitWord 配置填写指南

当前停在真实密钥配置节点。不要把密钥发送到聊天窗口，也不要整份覆盖已有 `.env`。

实际文件：`D:\AICRM\.env`。只追加/修改下面的 JitWord 配置段，保留数据库、Redis、认证等既有配置。`.env` 已被 Git 忽略；本轮没有填写真实凭据、没有改动该文件。

| 准确变量名 | 作用及获取位置 | 必填性 |
|---|---|---|
| `JITWORD_TENANT_KEY` | 对应官方 `tenantKey`，公司租户标识；由 JitWord 集成对接负责人下发 | 真实接入必填 |
| `JITWORD_PROVIDER_KEY` | 对应官方 `providerKey`，租户下应用标识；与该应用策略及审计关联，由对接负责人下发 | 真实接入必填 |
| `JITWORD_CLIENT_SECRET` | 对应官方 `clientSecret`，仅后端使用的换票、创建文档及 revoke 鉴权密钥；官方 Webhook 也说明使用该密钥，但完整签名原文待确认 | 真实接入必填，敏感 |
| `JITWORD_ENABLED` | 开放新建与换票；默认 false；真实联调时设 true | 联调必须启用 |
| `JITWORD_ALLOWED_ORIGINS` | CRM 浏览器页面的精确来源，协议、域名、端口必须完全一致；必须同时在 CRM `CORS_ORIGINS` 和 JitWord 应用策略白名单内 | 联调必须核对；可用默认值 |
| `JITWORD_API_BASE_URL` | 官方服务端 API 基址，默认 `https://inner.jitword.com/api/v1`；私有化环境由部署方提供 | 选填 |
| `JITWORD_EDITOR_URL` | 官方编辑器地址，默认 `https://inner.jitword.com/px-editor`；私有化环境由部署方提供 | 选填 |
| `JITWORD_SDK_CHANNEL` | 只允许 `v1`；SDK 地址由编辑器地址派生，不接受旧版/灰度通道 | 选填，默认 v1 |
| `JITWORD_TIMEOUT_MS` | 后端服务请求超时，1000–30000 毫秒，默认 10000 | 选填 |
| `JITWORD_TICKET_TTL_SECONDS` | 一次性票据有效期，60–300 秒，默认 60；票据不存入前端持久存储 | 选填 |
| `JITWORD_SESSION_TTL_SECONDS` | 会话硬截止时间，300–86400 秒，默认 900；不同于票据有效期 | 选填 |

凭据获取位置：[官方接入申请区](https://inner.jitword.com/#apply)。公开页面说明通过集成对接负责人确认后安全下发三件套；演示环境的注册、登录和管理后台入口均关闭，没有可据实提供的“控制台 → 密钥管理”路径。私有化部署请向部署管理员获取对应租户/应用配置。同步报备将使用的 CRM origin。

填写示意（空白处在本机填入实际值，不要提交）：

```dotenv
JITWORD_ENABLED=true
JITWORD_TENANT_KEY=
JITWORD_PROVIDER_KEY=
JITWORD_CLIENT_SECRET=
JITWORD_API_BASE_URL=https://inner.jitword.com/api/v1
JITWORD_EDITOR_URL=https://inner.jitword.com/px-editor
JITWORD_SDK_CHANNEL=v1
JITWORD_ALLOWED_ORIGINS=http://127.0.0.1:5173,http://localhost:5173
JITWORD_TIMEOUT_MS=10000
JITWORD_TICKET_TTL_SECONDS=60
JITWORD_SESSION_TTL_SECONDS=900
```

以上两个本机 origin 只有在 JitWord 侧也授权后才可用。不要加入通配符，也不要为排障扩大白名单。演示环境仅放无敏感内容的测试文档；正式地址应由私有化部署方提供。

后端加载依据：`apps/api/src/app.module.ts` 调用 `getEnvFilePaths()`，`apps/api/src/config/load-env.ts` 先取当前目录 `.env`，再取 `../../.env`，再按源代码或编译目录推导仓库 `.env`，路径去重；进程环境优先且不会被 dotenv 覆盖。使用标准 pnpm API 脚本时工作目录是 `D:\AICRM\apps\api`，若有该目录的 `.env` 会覆盖根文件同名键。本轮本机没有该文件，实际只加载 `D:\AICRM\.env`。`infra/docker/.env` 不供 API 自动读取。预检现在复用同一个解析器与路径解析，重复配置只输出变量名和路径，不输出值。

填写后，在现有后端终端按 Ctrl+C 停止该后端，再从 `D:\AICRM` 执行：

```powershell
pnpm --filter @doccrm/api start:dev
```

不要另开一个后端抢占端口。`.env` 的更改需要完整重启，不能依赖代码热更新。无须因为这些后端变量重建前端。生产启动需先构建，再按现有进程管理方式重启。

可执行 `pnpm jitword:preflight` 查看配置和公开端点检查；它不携带密钥、不创建文档、不换票，不证明真实鉴权成功。退出码 0 表示具备预检条件，1 表示公开端点失败，2 表示配置缺失、禁用、重复或校验失败。

填写完成后只回复“已在本机填写并重启，确认开始真实联调”，并说明使用 `localhost` 还是 `127.0.0.1`。无需提供任何密钥值。真实测试须使用隔离测试业务记录、两个不同 CRM 用户和一个只读用户，避免修改已有业务数据。

仍需向 JitWord 获取的非密钥资料：Webhook 签名原文/编码、时间戳单位与容差、完整 `contentChanged` 和 `commentCreated` 载荷、eventId 与 revisionId 规则、合法验签样例和重放响应要求；服务端按 docId/revisionId 读取正文、历史导出、评论及定位的接口、响应和授权范围。公开文档缺失，当前不能安全实现这些部分。


---

## 2026-11-16 本轮代码续接更正

本轮独立续接以 feature/m6-phase1-closeout / 427413f 和 23 项既有修改为基线；没有切分支。**保持 JitWord 关闭；真实启用必须另行明确授权。** 上文开启步骤仅作历史参考，不是本轮执行指令。本轮未修改 .env；有效配置复核为 enabled=false、三项凭据非空，未验证其有效性。上文“凭据缺失”快照不代表当前状态。

本轮完成撤权竞态、队列失败及出票失败补偿、SDK 销毁卡住修复，离线测试 145/145 通过；类型检查、ESLint、前后端构建通过。独立 API 离线 HTTP 集成为 12 项，不使用旧迁移/清库 harness。真实联调仍为 0/15，M2 仍为 BLOCKED。完整文件清单、根因、证据边界及续接位置见 [本轮开发进度报告](m2-jitword-development-report-2026-11-16.md)。
