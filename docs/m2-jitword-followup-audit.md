# M2 本轮续接审查问题清单

基线：2026-11-16，D:\AICRM，feature/m6-phase1-closeout，427413fafa1ce743ac7d4df3caf11ba7927f57e2；15 个已跟踪修改、8 个未跟踪文件已完整备份。

| 编号 | 类别 | 根因及计划 |
|---|---|---|
| C01 | 代码缺陷 | requestRevoke 在逐个排队时遇失败便退出，后续会话未标记待撤销；先批量持久化待撤销，再逐个尝试排队，保留失败审计与可重试状态。 |
| C02 | 代码缺陷 | 签票最终状态读取早于异步授权检查，检查期间会话可已撤销；授权后再次读取状态并检查票据/会话截止时间。 |
| C03 | 代码缺陷 | 远端出票后本地 jti 写入异常缺少补偿；失败时尝试远端撤销，并尽力持久化 jti 与待撤销记录。 |
| C04 | 代码缺陷 | 前端等待 SDK destroy 完成才撤权；销毁卡住会阻塞撤权。独立提交撤权请求，并移除旧 iframe 容器。 |
| C05 | 测试缺口 | 旧 test-app 自动 runMigrations/resetDatabase/flushdb，与本轮禁令冲突；新增不加载 AppModule/数据库驱动/旧 harness 的离线 HTTP 集成入口，保留真实 controller/service/client 与授权调用链，授权查询结果使用替身，仅替换 I/O。 |
| C06 | 文档风险 | 既有配置指南含开启示例和立即启用步骤，与本轮保持关闭冲突；保留历史正文，追加明确的本轮约束与续接门槛。 |
| V01 | 厂商资料缺失 | 服务端按 docId/revisionId 读取正文、历史版本恢复/导出、批注与稳定定位契约缺失；保持拒绝，不自造 API。 |
| V02 | 厂商资料缺失 | Webhook 只有算法和头格式，缺签名原文/编码/时间窗/完整事件/幂等键；保持 fail-closed，无接收控制器，不能声称验签/防重放/重复处理已完成。 |
| L01 | 真实联调未执行 | 当前身份映射链正确；跨账号协同、只读拒写、撤权时延、票据兑换重放、保存重开、版本和批注均需独立授权后真实验证。 |
| C07 | 代码缺陷（已修复） | 换票请求虽发送 host authority，但未校验上游实际返回的 authority、docId、origin 和 scopes；现已严格校验，任何不匹配均拒绝交付 Ticket，并尝试撤销未交付的 jti。新增响应异常、scope 缺失/扩张/重复、文档和来源不匹配测试。 |

官方依据：本轮只读获取 https://inner.jitword.com/、https://inner.jitword.com/px-editor/iframe-sdk/manifest.json、capability schema 及官方 Demo 包。官方契约确认 host authority、externalSubject、一次性换票、revoke 和换票响应中的 authority/scopes/docId/origin；未向厂商发送鉴权请求、未创建文档。未取得新增正文或完整验签契约。

保存链结论：浏览器 SDK 保存通知只能作为编辑器报告；CRM 当前没有经服务端核验的正文/版本落库链。M3 本地附件版本和合同业务修订不能替代 JitWord 正文版本。此项仍阻断 M2 完整验收。
