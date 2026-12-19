> 2026-11-17 真实增量联调：使用现有凭据、同一份明确标记的合成隔离文档，在独立进程中临时启用连接（未修改 .env/开发服务），真实创建文档、出票、撤销均收到200。发现厂商 sessionExpiresAt 为毫秒数，已修复为安全归一化并继续校验完全相同硬截止、host/docId/origin/scopes。最终适配器鉴权通过，票据已撤销；未保存票据/密钥。此证据不等于当前登录用户经CRM后端、SDK编辑器、多人协同、持久化快照或Webhook全链路通过。M2仍未达到完整验收条件。保留合成文档 mwk53wqxebbmrgbty8g 作为后续验收对象，未擅自调用未知删除接口。

# JitWord 接入状态（2026-11-16）

M2 状态：**BLOCKED**。本轮公开端点预检通过，本地配置/换票/权限/编辑器/创建适配修复已落地；没有真实鉴权联调通过的证据。

- [本轮原有实现审查](m2-jitword-original-audit.md)
- [缺口修复、测试、安全与数据库边界](m2-jitword-closeout.md)
- [配置变量、官方获取位置、实际文件与重启步骤](m2-jitword-configuration.md)
- [T01—T15真实联调记录及阻断条件](m2-jitword-live-test-record.md)

本机标准 API 启动当前只发现 D:\AICRM\.env，无 JITWORD_* 定义，采用默认禁用状态。真实密钥文件没有被本轮修改。旧报告中的本机配置快照已被本页更新；历史报告保留其当时证据，不能作为今天的真实联调结果。

JITWORD_TENANT_KEY / JITWORD_PROVIDER_KEY / JITWORD_CLIENT_SECRET 由 https://inner.jitword.com/#apply 的对接负责人安全下发，在本机根.env填写，禁止发送到聊天或提交Git。演示站不开放管理后台。

公开SDK为v1，loader/runtime1.1.0、协议1.0、52项能力；API manifest独立标记1.0.0、默认ticket300秒、session900秒。配置默认ticket60秒，session900秒，请求发送官方sessionExpiresAt硬截止并校验回显，Bull到期撤销作为补充。

Webhook公开说明缺少签名原文和完整事件载荷，独立后端正文/指定版本/评论定位接口未公开，继续明确拒绝，不造接口或正文。SDK客户端状态不能冒充服务端持久化验证。正文版本、Webhook 事件账本、幂等、恢复及待厂商确认项的实施设计见 [M2-JitWord-正文版本与Webhook实施设计](M2-JitWord-正文版本与Webhook实施设计.md)。


---

## 2026-11-16 本轮代码续接更正

本轮独立续接以 feature/m6-phase1-closeout / 427413f 和 23 项既有修改为基线；没有切分支。**保持 JitWord 关闭；真实启用必须另行明确授权。** 上文开启步骤仅作历史参考，不是本轮执行指令。本轮未修改 .env；有效配置复核为 enabled=false、三项凭据非空，未验证其有效性。上文“凭据缺失”快照不代表当前状态。

本轮完成撤权竞态、队列失败及出票失败补偿、SDK 销毁卡住修复；后续增量补齐换票响应的 Host authority、docId、origin 和 scopes 一致性校验。API 单元 96/96、M2 离线 HTTP 集成 12/12、Web 单元 39/39，typecheck/lint/build 通过。真实联调仍为 0/15，M2 仍为 BLOCKED。完整证据见 [本轮开发进度报告](m2-jitword-development-report-2026-11-16.md)。
