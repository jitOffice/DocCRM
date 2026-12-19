# M3-C/D/E/F 代码与阶段验证报告

2026-11-15，D:\AICRM。M3-A/B 沿用原模块；本报告不是整个项目的完成声明。

## 实现

- Nest `AiModule` 与 `/admin/ai-providers`：Provider 新增/编辑、乐观版本校验、默认模型唯一约束、启停、真实 HTTP 连接测试。支持 OpenAI-compatible / Ollama 的 `/v1/chat/completions` 协议；可配置 max_tokens/max_completion_tokens、temperature、输出上限、超时、重试及流式 usage。
- 密钥写入 AES-256-GCM（Provider ID 作为 AAD），私有 key 文件或 `AI_ENCRYPTION_KEY`；已有加密数据丢失 key 文件时拒绝自动换钥。接口不返回密文或明文，审计不保存密钥。请求只允许 `AI_ALLOWED_ORIGINS` 中明确配置的 origin，禁止重定向、URL 凭据和查询串。该名单应由部署方配置受信任模型地址。
- 每次真实调用记录当前用户、模型、状态、次数、耗时和实际 token 用量；上游不提供 usage 则为 null。上游错误只保留安全错误码，不回传响应正文。已有输出后不自动重试，避免重复生成。
- `/ai` 持久会话、任务、步骤、授权检索、证据定位、事实/推断/建议三段输出、流式文本落库、停止保留部分输出、当前用户历史和调用记录。Bull 队列恢复丢失的待处理任务；运行超时恢复保留草稿。
- 只注册固定工具 documents.search/read、crm.summary、tasks.draft；无任意 SQL/Cypher/脚本执行。文档使用既有 MySQL FULLTEXT/ngram，不引入 Embedding 或向量库。
- 模型调用前、生成中、结果读取和人工确认时重新校验当前业务权限。引用资料撤权后隐藏分析与来源。最多带入 3 条仍有权限的历史回答。
- 推荐任务先生成草稿，后端明确确认、重新检查任务创建权限、证据权限、截止时间、版本；同一事务复用 CrmService 创建真实任务，确认重试返回同一个 taskId。没有确认时不写任务表。

## 数据与接口

Migration 10 `1794564000000-M3AiProviders`：ai_provider、ai_call_log；Migration 11 `1794565000000-M3AiWorkspace`：ai_conversation、ai_run、ai_action_draft。开发库未执行新增迁移。

新增权限 ai:provider:read/manage/test（SYS_ADMIN）和 ai:workspace:use、ai:logs:read（个人角色）。没有给 SYS_ADMIN 或 SALES 自动增加财务写权限。AI 日志/会话/草稿按 owner 隔离。

API 前缀 `/api/v1`：GET/POST ai/providers，PUT ai/providers/:id，POST ai/providers/:id/default、test；GET ai/availability、ai/calls、ai/tools、ai/conversations、ai/conversations/:id/runs、ai/runs/:id；POST ai/runs、ai/runs/:id/cancel、ai/runs/:id/drafts；GET ai/runs/:id/drafts；POST ai/drafts/:id/confirm、reject。业务智能接口见 M5 报告。

## 验证及边界

- Provider 6 项独立真实 MySQL/HTTP 集成通过。
- 工作台最初 9 项集成通过；加入 M5 和草稿拒绝审计后共 14 项通过（真实文档解析、Bull、权限、取消、并发、引用、恢复、正式任务写入、拒绝幂等与审计）。
- 传输与引用单元 3 项通过。引用校验检查编号和段落格式，**不能证明模型每句语义都被证据支持**。
- 浏览器 Provider、上传、问答、原文、确认任务、停止、业务快照与图谱 7 类场景通过，1440/390 无页面横向溢出。
- HTTP 模型仅为协议测试夹具，结果明确标记 `modelProtocolFixture=true, liveLlmVerified=false`。没有真实外部模型质量、计费、限流或大规模并发验收，不能以固定响应声称真实业务推理已完成。
- 当前 Agent 为受控编排，任务草稿由用户填写确认；未实现任意自主规划或所有业务对象的自动回填。当前单租户架构不因此变成多租户。

运行方式与配置见 `.env.example`；密钥文件须单独备份，不放静态文件目录或 Git。现有开发库新增结构仍按用户约束保持待确认，不影响独立测试库开发。
