# M2 缺口修复与交付报告

日期：2026-11-16（Asia/Shanghai）。项目：D:\AICRM / DocCRM 智联客户平台。阶段状态：**BLOCKED，未完成 M2 验收**。

## 1. 执行基线与原有实现审查

用户指定检查点为 feature/m6-phase1-closeout / 764964b。实际执行前工作区干净，main 和现有 feature 分支都指向 427413fafa1ce743ac7d4df3caf11ba7927f57e2，764964b 为其父提交。本轮切换到既有 feature/m6-phase1-closeout，保留多出的 M6 收尾提交，HEAD 未变。没有新建分支、提交、推送、合并或回退。

已检查 JitWord API 目录、所有相关前端引用、SDK 类型与初始化、业务绑定、Ticket、当前用户与 CRM ACL、撤权触发点、队列、配置加载、根 README/.env.example/.gitignore、既有单元及集成测试。初始差距表见《M2-原有实现审查.md》。未开展 M7 或全系统人工验收。

## 2. 本轮修复

| 修复 | 实现与证据 |
|---|---|
| 配置安全 | `apps/api/src/config/jitword.config.ts` 拒绝示例凭据、控制字符、前端命名的文档密钥、空来源白名单及非安全远程来源；中文报错不含值。新增 jitword-hardening.spec.ts 参数化测试 |
| 票据校验 | `jitword.client.ts:83` 调用真实官方换票路径，继续使用 host authority；新增 jti 格式、整数有效期和不超请求TTL的响应校验。错误响应不交给前端；远端错误正文不回显 |
| 最终权限复核 | `jitword-session.service.ts:262` 在审计/到期任务处理后，交付前再查会话状态、最新ACL和待撤权状态；跨文档存在该用户待撤权时同样拒绝签票。会话竞态与pending测试通过 |
| 当前账号校验 | `document-bindings.service.ts:227` 的授权回调每次查ACTIVE账号，防止请求进行期间账号停用后仍获得访问 |
| 失败审计 | `jitword-session.service.ts:302` 记录 issue_failed、FAILURE及白名单错误码，不保存ticket或上游异常内容；成功审计继续保留。数据库自身不可用时无法保证审计落库，但不会因此放出票据 |
| 真实创建适配 | `jitword.client.ts:133` 使用官方POST /embed/documents，当前actor，宿主权威；`document-bindings.service.ts:135` 创建前后均检查CRM权限、账号及业务状态，随后复用既有关联流程。没有自动重试非幂等创建；权限变化或关联失败记录远端docId以供恢复 |
| 页面创建入口 | `DocumentBindingsPanel.vue` 在已启用配置且可管理业务时提供“新建协同文档”，沿用现有弹窗和样式；已有文档绑定保持独立 |
| 编辑器恢复 | `JitwordEditorDialog.vue` 增加15秒SDK加载超时、30秒iframe就绪超时、中文业务错误、重新连接、新票回调、跨关闭/重开生命周期隔离；迟到票据撤销 |
| 权限失效 | sessionExpired、userDisabled、permissionChanged时销毁编辑器、撤销已知会话并清除编辑标签；重新打开重新校验，不靠UI readonly充当权限边界 |
| DOCX及侧栏 | 按官方1.1.0方法提供importDocx，限制非空DOCX/30MB，替换前确认，只给编辑用户入口；完整原生外壳用于版本、评论与导出操作。SDK/策略实际展示与行为仍需真实验证 |
| 保存和协作提示 | 监听公开的saveStateChanged、contentChanged、onlineUsersChanged、connectionChanged；不显示未知原始字段，不宣称保存已通过服务端核验 |
| 公开预检 | scripts/jitword-preflight.mjs 复用后端配置模块和加载路径，报告重复变量名，支持根.env缺失；只GET公开端点，不携带密钥、不换票、不创建文档；与SDK/API不同manifest版本分别核对 |

原有revoke/Bull流程继续使用：每个任务10次指数退避、保留失败任务及REVOKE_PENDING、下次服务启动恢复；当前用户已有的关闭会话接口可再次提交pending撤权。没有新增Webhook事件队列或伪验签接口。

## 3. 修复后差距表

| 功能 | 状态 | 代码与本轮测试证据 | 剩余条件 |
|---|---|---|---|
| SDK | 部分完成 | config/jitword.config.ts；web JitwordEditorDialog.vue；公开v1 loader/manifest 200；组件测试通过 | 真凭据SDK握手 |
| 身份 | 部分完成 | document-bindings.controller/service；session及binding单元测试验证当前actor/不同用户 | 两个真实CRM账号核对 |
| 换票 | 部分完成 | jitword.client.ts、session.service；22项JitWord单元测试 | 真实服务端响应及成功审计 |
| 权限 | 部分完成 | binding service；4项新增CRM授权测试 | 真实viewer/editor拒写与越权测试 |
| 编辑器 | 部分完成 | EditorDialog；6项针对性组件测试 | 真实iframe、版本、批注及导出UI检查 |
| 协同 | 外部依赖阻断 | 使用官方完整协同模式，未伪造在线人数 | 两账号真实协同 |
| 保存 | 外部依赖阻断 | 事件提示及重新连接；组件测试明确提示待重开核对 | 真实跨会话及服务端持久化证据 |
| Webhook | 外部依赖阻断 | verifyWebhook明确拒绝；没有可接受未验签事件的控制器 | canonical input、时间戳规则、完整事件载荷、幂等键、公开回调地址 |
| 正文 | 外部依赖阻断 | getRevisionContent明确拒绝；单元测试验证不造正文 | 官方服务端正文读取契约和授权 |
| 版本 | 外部依赖阻断 | SDK原生版本能力；没有把修订列表当成历史正文 | 指定版本内容API或正式替代契约 |
| 批注 | 部分完成 | SDK原生完整侧栏；DOCX导入明确提示不含原批注 | 真评论/定位、服务端读取契约 |
| 撤权 | 部分完成 | session pending/重试/跨用户关闭/签票竞态单元测试通过；原有角色/共享/解绑hook保留 | 真实revoke、原会话失效时延、重开降权 |
| 失败重试 | 部分完成 | Bull及前端重新连接，失败重试和迟到票据测试通过 | 真断网恢复、队列耗尽运维验证；Webhook处理被契约阻断 |

## 4. 服务端正文、版本和批注能力结论

| 问题 | 可确认范围 |
|---|---|
| 有服务端正文API吗？ | 当前公开embed接入说明及官方示例未公开。不能断言私有化产品绝无能力；需厂商给出已授权接口 |
| 可按docId读正文吗？ | SDK按绑定docId打开后可getContent，但这不是CRM后端独立读取API |
| 可按revisionId读吗？ | 未公开指定历史正文契约；SDK修订的revisionId也不能当作历史版本正文ID |
| 能导出DOCX吗？ | 官方SDK有exportDocx，并受会话和导出策略约束；独立后端/指定历史版本导出未确认 |
| 能读评论批注吗？ | SDK提供listComments和评论写操作；独立服务端接口未确认 |
| 能取段落定位吗？ | SDK有getSelection/setSelection/scrollTo，但公开说明未完整定义评论定位、段落锚点及版本稳定性 |
| 需要额外授权吗？ | SDK读操作需要document:read，评论写需要comment:write；后端正文授权范围未公开，不能猜测 |

替代方案和证据限制见《M2-真实联调记录.md》。本轮没有模拟正文/历史版本，也没有把M3本地附件索引冒充JitWord同步。

## 5. 数据库变更

**本轮没有新增或修改表、字段、实体或Migration。** 复用既有biz_document_binding、biz_jitword_session、sys_operation_log。未连接开发数据库，未运行迁移、回滚、重置、seed或e2e。已有JitWord Migration是否已应用到本机库未通过连接验证；启用后API仍会检查会话表。因为本轮无DDL，新增Migration回滚测试不适用。

没有操作既有业务数据。后续联调需要建立专用测试记录/独立测试库；不能直接运行会重置既有测试库的旧e2e harness冒充安全验证。

## 6. 配置交付

完整变量、官方获取位置、实际路径和重启步骤见《M2-配置填写指南.md》。关键三项为JITWORD_TENANT_KEY、JITWORD_PROVIDER_KEY、JITWORD_CLIENT_SECRET，实际填写D:\AICRM\.env。官方采用接入负责人安全下发，演示站不开放管理后台，未编造控制台路径。

真实.env没有被本轮修改；根.env.example已补充说明；.gitignore既有规则足够且已实测，未为制造文件变化而改动。客户端构建中72个JS/CSS/HTML文件未发现服务端密钥头、密钥变量名或单元测试密钥标记。实际clientSecret未配置，因此真实密钥值逐字比较不适用，不能冒称已检验实际密钥泄漏。

## 7. 自动化与公开预检

最终结果见配套原始日志及JSON：

- API：16套，88项单元测试通过；包括原有模块及新增M2测试。
- Web：9套，37项单元测试通过；含M6原有组件测试。
- 合计125项；没有未处理异步异常。
- pnpm build通过；保留现有前端包体超过500KB的构建提示，本轮未扩大为全系统优化。
- pnpm typecheck、pnpm lint、git diff --check通过。
- 公开端点预检5/5通过；配置禁用且缺少三项凭据，退出码2、状态BLOCKED，liveAuthenticatedIntegrationVerified=false。
- 未执行真实鉴权、签票、协同、保存、revoke或Webhook测试。未运行数据库集成与迁移检查。单元替身不计入真实测试通过。

初次构建发现新增测试参数类型缺失，补充后构建通过；补充导入测试曾暴露测试拆卸过早清除异步替身的问题，改为等待撤权清理后最终回归通过。这些失败已修复，没有忽略未处理异常。

## 8. 安全检查

| 项目 | 结果与边界 |
|---|---|
| 越权/跨用户 | CRM授权、数据范围和账号ACTIVE复核；单元测试通过，真实账号验证仍阻断 |
| 票据存储/日志 | 数据库与审计不存ticket，前端仅回调持有；HTTP请求日志不记录请求体或响应体；SDK debug关闭 |
| Origin | 精确白名单、CRM CORS子集；仅HTTPS或本机HTTP；JitWord侧profile仍需报备核对 |
| 上游错误与重定向 | 统一脱敏；redirect:error避免携带服务端secret追随重定向 |
| 票据过期/重放 | TTL与session硬截止适配保留；真实重复兑换和过期行为必须T13验证 |
| Webhook重放 | 未开放接收接口，不接受未验签数据；尚未实现完整防重放，保持BLOCKED |
| 撤权与解绑 | 既有撤权hook保留，pending期间按文档/账号拒绝发票，失败可重试；远端失效仍待T12 |
| 配置泄漏 | 本机.env被忽略；未发现前端secret注入；详见安全静态检查JSON |

## 9. 未解决问题

1. 三项真实凭据及JitWord侧origin授权尚未具备，真实联调0/15完整通过。
2. Webhook canonical input、时间戳、eventId/docId/revisionId、签名轮换和完整合法示例未公开；Controller、验签、时间窗、防重放、事件表、幂等、Bull处理、失败记录、人工重放均不能据此安全落地。
3. 独立后端读取正文、指定版本、历史导出、评论及段落定位缺乏正式契约；服务端持久化核验尚未完成。
4. DOCX前端导入不保留原始批注、页眉页脚；须保留原件。其他不支持格式由SDK拒绝，不能保证全量还原。
5. 远端创建和本地关联不是分布式原子事务。已知远端docId但关联失败时记录审计供恢复；创建响应丢失或本地审计存储同时故障时需按JitWord侧审计人工对账。没有猜测删除API或盲重试制造重复文档。
6. 本轮未实际验证数据库会话表是否已迁移；未执行独立数据库集成或原有M3～M6全量人工验收，单元/编译通过不能替代这些检查。
7. 真撤权的在线连接断开时延和权限变更链路仍需测量；官方描述下一请求/建连最多5秒开始拒绝，不能据此宣称所有现有长连接已经立即断开。

## 10. 阶段状态与停止点

**M2 = BLOCKED。** 本轮可据公开契约完成的本地修复已落地并通过自动化验证；M2完整完成标准仍未达成。现在停在本机真实配置节点，等待用户填写并确认后再进行真实联调。即便密钥已填，Webhook和服务端正文契约缺失仍会继续阻断相应验收项。

修改文件清单见《M2-修改文件清单.md》。未提交、未推送、未合并main，未开展M7。


---

## 2026-11-16 本轮代码续接更正

本轮独立续接以 feature/m6-phase1-closeout / 427413f 和 23 项既有修改为基线；没有切分支。**保持 JitWord 关闭；真实启用必须另行明确授权。** 上文开启步骤仅作历史参考，不是本轮执行指令。本轮未修改 .env；有效配置复核为 enabled=false、三项凭据非空，未验证其有效性。上文“凭据缺失”快照不代表当前状态。

本轮完成撤权竞态、队列失败及出票失败补偿、SDK 销毁卡住修复；后续增量又补齐上游 Host authority、docId、origin 与 scopes 的响应一致性校验。当前 API 单元测试 96/96、M2 离线 HTTP 集成 12/12、Web 单元测试 39/39；类型检查、ESLint、前后端构建通过。真实联调仍为 0/15，M2 仍为 BLOCKED。完整文件清单、根因、证据边界及续接位置见 [本轮开发进度报告](m2-jitword-development-report-2026-11-16.md)。
