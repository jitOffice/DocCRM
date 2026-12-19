# M2 真实联调记录（2026-11-16）

状态：**BLOCKED，未执行真实鉴权联调**。用户要求填写并确认真实配置后再测试；本轮在该节点暂停。全部单元测试中的 SDK、Ticket、revoke 替身均不计入以下真实测试通过数。

本轮只读公开端点预检：编辑器页面、SDK v1 loader、SDK capability manifest、capability schema、API manifest 五项均 HTTP 200。SDK loader/runtime 1.1.0，协议1.0，v1，52项能力；API manifest 独立标记 loader/runtime 1.0.0，ticket默认300秒、session默认900秒。API 与 SDK manifest 版本号分别记录，不互相替代。根 `.env` 未定义 JitWord 配置，默认 disabled，缺少 TENANT_KEY / PROVIDER_KEY / CLIENT_SECRET。未发送带密钥的请求，未创建远端文档、订阅 Webhook 或访问真实正文。

| 编号 | 场景 | 当前结果 | 后续所需证据 |
|---|---|---|---|
| T01 | 真实服务连接 | 部分完成：公开端点通过；鉴权 BLOCKED | CRM 后端真实换票成功、会话标识与成功审计，不记录 ticket/secret |
| T02 | 管理员打开 | BLOCKED | 独立管理员账号进入测试文档，身份与权限一致 |
| T03 | 销售打开 | BLOCKED | 不同 externalSubject，按 CRM 数据范围进入同一测试文档 |
| T04 | 只读用户打开 | BLOCKED | viewer票据，写入、导入与批注写操作被服务端拒绝 |
| T05 | 编辑用户编辑 | BLOCKED | editor票据，变更唯一测试标记 |
| T06 | 两账号协同 | BLOCKED | 两个独立登录会话，不共享 token；各自光标和内容同步 |
| T07 | 保存和刷新 | BLOCKED | 保存后销毁编辑器，重新换票打开；必须有额外持久化证据 |
| T08 | 真实 Webhook | BLOCKED：签名原文/载荷契约缺失 | 合法回调验签、时间窗、eventId/docId/revisionId 及事件记录 |
| T09 | 重复事件幂等 | BLOCKED：依赖 T08 | 相同eventId不重复处理，过期/篡改/重放拒绝；不得用本地自造签名替代 |
| T10 | 指定版本读取 | BLOCKED：服务端 API 未公开 | 明确选定版本ID，返回相应历史内容；不存在版本返回错误，不回退最新 |
| T11 | 批注和评论 | BLOCKED | 两账号创建/读取/解决评论，核对作者及定位；导入原DOCX批注不在 SDK 导入支持范围 |
| T12 | 编辑权限撤销 | BLOCKED | 管理员降权 → CRM更新 → revoke确认 → 原会话读写失效 → 重开viewer或拒绝；失败期间不得签编辑票据 |
| T13 | 票据失效 | BLOCKED | 同票二次兑换409，超时兑换失败，session硬截止拒绝；保留脱敏结果 |
| T14 | 服务异常恢复 | BLOCKED | 网络失败重连取新票，revoke失败待撤销并重试，恢复后失效；过期/撤权不得恢复编辑能力 |
| T15 | 重开内容一致 | BLOCKED | 新实例读取同一标记；比较服务端版本/正文或官方服务端导出哈希与文本 |

T07/T15 的替代证据路径：公开 SDK 支持 getContent、listVersions、diffVersions、exportDocx；可以在独立新会话中重开同一文档、检查版本、导出并比较标记与哈希，作为跨会话持久化的辅助证据。SDK getContent 的本地状态或编辑器“已保存”提示不能独立证明服务端持久化；指定 revisionId 正文和独立后端核验要求仍为 BLOCKED。若官方确认 exportDocx 返回的是服务端已持久化版本，需同时取得正式响应契约后再据此设计核验。

Webhook 支持事件的公开范围：contentChanged、saveStateChanged、auditEvent、commentCreated、commentResolved。SDK 事件清单与出站 Webhook 不同，不能因为 SDK 有某事件就假定 Webhook 也有。公开文档只说明 HMAC-SHA256、`X-Webhook-Signature: t=...,v1=...`、推送5秒超时、上游3次退避和死信重放；这些不足以推断签名原文和回调字段。

目前真实测试通过：**0/15**。公开无鉴权预检通过不计为 T01 完整通过。


---

## 2026-11-16 本轮代码续接更正

本轮独立续接以 feature/m6-phase1-closeout / 427413f 和 23 项既有修改为基线；没有切分支。**保持 JitWord 关闭；真实启用必须另行明确授权。** 上文开启步骤仅作历史参考，不是本轮执行指令。本轮未修改 .env；有效配置复核为 enabled=false、三项凭据非空，未验证其有效性。上文“凭据缺失”快照不代表当前状态。

本轮完成撤权竞态、队列失败及出票失败补偿、SDK 销毁卡住修复；后续增量补齐了换票响应的 Host authority、docId、origin 和 scopes 一致性校验。API 单元 96/96、M2 离线 HTTP 集成 12/12、Web 单元 39/39，typecheck/lint/build 通过。该增量仍是离线验证，真实 T01—T15 通过数保持 0/15，M2 仍为 BLOCKED。完整证据见 [本轮开发进度报告](m2-jitword-development-report-2026-11-16.md)。
