# DocCRM M2 JitWord 代码续接交付报告

日期：2026-11-16（Asia/Shanghai）。仓库：D:\AICRM。

**阶段状态：M2 BLOCKED / 待真实联调，未标记 COMPLETE。** 本轮已完成可依据现有契约确定的代码修复、离线回归及联调准备。JitWord 保持关闭；真实协同、服务端正文持久化、版本恢复、Webhook 验签与权限撤销的远端效果尚未验收。

## 1. 执行边界及既有修改保护

起止分支均为 feature/m6-phase1-closeout，HEAD 均为 427413fafa1ce743ac7d4df3caf11ba7927f57e2。执行前 15 个已跟踪修改、8 个未跟踪文件，共 23 项，已保存原始字节、SHA-256 清单和原始 git diff。23 项文件均仍存在，备份哈希全部一致；续接改动建立在已有实现之上，没有恢复到 HEAD 或删除既有文件。

未切分支、提交、推送、reset、clean、checkout；未改 .env 或 .env.example；未执行迁移、Reset、Seed、Schema Sync、清库或 Redis flush。未连接业务数据库或厂商鉴权接口。数据库 doccrm_dev、迁移 18/18 和基础设施恢复状态沿用用户提供的现状，本轮未将其宣称为独立复验结果。

按 API 实际环境加载逻辑只读复核：enabled=false，三项凭据均非空。非空不证明有效；未输出凭据值，也未换票或创建真实文档。真实 .env 的起止 SHA-256 一致。旧文档关于凭据缺失的快照已加本轮更正说明。

## 2. 全链路审查结果与已完成能力

已检查 apps/api/src/jitword、documents、config，及 apps/web/src/components/crm、services、types 中相关实现；先读取五份指定文档，再追踪 RBAC、CRM/Finance 撤权调用、Bull 处理和测试入口。

| 链路 | 代码结论 | 验证边界 |
|---|---|---|
| 配置 | 复用现有配置解析、来源白名单、凭据校验与固定 v1 SDK | 有效配置关闭，凭据未鉴权 |
| 绑定 | docId 与业务对象唯一绑定；ACTIVE 及绑定内容在签票期间复核；保留解绑历史 | 既有 DB 约束未用真实数据库重测 |
| 身份 | Controller 的 CurrentUser.id/displayName 进入 externalSubject；无创建者身份替换或 Ticket 共享 | 两账号离线并发进入通过，真实协同未测 |
| 授权 | 复用 CRM/Finance 读取权限及数据范围，再由更新权限、更新数据范围和业务状态决定 EDIT/READ；校验 ACTIVE 账号 | 未绕过或改写生产 RBAC；离线集成的授权查询结果为替身 |
| Ticket | 每次签发新票、不存明文；请求 host authority；只读仅 document:read；交付前复核权限、会话状态和有效期 | 一次性兑换、远端重放拒绝及硬截止仍需真实验证 |
| 撤权 | 保留既有用户、角色、科室、业务共享、状态变化和解绑触发点；修复批量排队失败及交付竞态 | Bull/厂商使用替身，无法据此保证现有远端长连接已失效 |
| 编辑器 | 保留现有 UI、初始化/重连/迟到票据清理/中文提示；销毁卡住时独立撤权并移除 iframe | SDK 替身组件测试，未真实加载鉴权 iframe |
| 保存 | 中文显示 SDK 保存状态；明确只是编辑器报告，未认定 CRM 已持久化；保存失败提示不显示原始异常 | 浏览器→JitWord 后的 CRM 正文/版本落库链仍缺契约 |
| 版本/批注 | 保留原生 full 侧栏；M3 附件版本、合同业务修订均不能冒充 JitWord 版本 | 列表、历史正文、指定版本恢复、定位与跨用户作者/权限及审计仍待真实验收 |
| Webhook | verifyWebhook 仍明确拒绝；没有接受未验签事件的控制器 | 原始 body、验签、时间窗、防重放、幂等及异常审计尚未实现，不能计为通过 |

## 3. 本轮问题根因及具体修复

| 编号 | 根因 | 修复 |
|---|---|---|
| C01 | requestRevoke 逐个标记后立即排队；首个队列错误会使后续会话继续 ACTIVE | 以一次条件 UPDATE 标记全部受影响会话为 REVOKE_PENDING，然后逐个尝试排队；失败不停止后续提交，保留待重试状态并写脱敏失败审计，最终返回中文错误 |
| C02 | 最后一次会话状态读取早于异步 ACL 检查；撤销可在检查期间已完成；签票耗时也未从有效期扣除 | ACL/待撤销检查结束后重新读取会话，要求 ACTIVE；校验会话截止，并保守扣除换票、审计、排队全部耗时，过期不交付 |
| C03 | 远端已出票后，初次 jti 写库等异常未统一进入补偿 | 所有出票后的失败进入统一补偿：尝试远端 revoke，尽力存储 jti、截止时间及 REVOKED/REVOKE_PENDING；补偿失败排队重试；审计记录固定错误码，无 Ticket 或原始技术错误 |
| C04 | cleanup 等待 SDK destroy Promise 完成后才提交撤权 | 独立发起撤权，不等待第三方销毁 Promise；销毁异常被隔离，同时移除旧 iframe；保留窗口代次隔离和迟到票据撤权 |
| C05 | 旧 test-app 自动执行 runMigrations/resetDatabase/flushdb，与本轮禁令冲突 | 新增独立 Jest 入口，只启动隔离的 Nest HTTP 应用；真实 JWT/Guard、DTO、Controller、BindingService、SessionService、Client 贯通；不导入 AppModule、旧 harness 或 dotenv，I/O 使用内存替身 |
| C06 | 旧配置指南包含后续开启步骤，且凭据快照过时 | 在既有文档追加本轮约束和快照更正，历史内容保留；不执行旧开启指令 |

边界：数据库和厂商同时不可用时，不能保证补偿记录/审计成功落库；票据不交付且远端硬截止是补充约束。业务权限更新与 Bull/远端 revoke 并非分布式原子事务；实际撤销时延与失败恢复仍须真实联调，不能承诺撤权瞬间所有已打开连接立即失效。

## 4. 本轮修改文件清单

以下均相对 D:\AICRM；未列文件保留原有状态。

| 文件 | 本轮变化 |
|---|---|
| apps/api/src/jitword/jitword-session.service.ts | 批量撤权、最终复核、过期拒绝、失败补偿与审计 |
| apps/api/src/jitword/jitword-session.service.spec.ts | 在既有未跟踪测试上增加 6 项回归 |
| apps/web/src/components/crm/JitwordEditorDialog.vue | 撤权与 SDK 销毁解耦、iframe 清理 |
| apps/web/src/__tests__/jitword-editor.spec.ts | 在既有未跟踪测试上增加 2 项回归 |
| apps/api/package.json | 增加 test:m2:offline 命令 |
| apps/api/jest-m2-offline.config.cjs | 新增无数据库副作用的集成入口 |
| apps/api/test/m2-jitword-offline.e2e-spec.ts | 新增 12 项离线 HTTP 集成测试 |
| docs/m2-jitword-followup-audit.md | 新增本轮问题清单，修复前形成 |
| docs/m2-jitword-configuration.md | 追加保持关闭及配置快照更正 |
| docs/m2-jitword-closeout.md | 追加本轮报告链接和结果 |
| docs/m2-jitword-live-test-record.md | 追加本轮真实测试仍为 0/15、凭据仅非空 |
| docs/jitword-integration-status.md | 追加本轮状态与报告链接 |
| docs/m2-jitword-development-report-2026-11-16.md | 本完整报告 |
| docs/M2-JitWord-正文版本与Webhook实施设计.md | 正文版本、Webhook、数据模型、失败恢复及厂商契约的实施设计稿 |

## 5. 测试、检查与构建

| 项目 | 执行入口 | 最终结果 |
|---|---|---|
| API 单元 | pnpm --filter @doccrm/api test | 16 套、96/96 通过 |
| API 离线集成 | pnpm --filter @doccrm/api test:m2:offline | 1 套、12/12 通过 |
| Web 组件/单元 | pnpm --filter @doccrm/web exec vitest run | 9 套、39/39 通过 |
| TypeScript | pnpm typecheck | 通过 |
| ESLint | pnpm lint | 通过，max-warnings=0 |
| API + Web 构建 | pnpm build | 通过；前端保留包体超过 500KB 的既有提示 |
| 补丁检查 | git diff --check | 通过 |
| 基线保护 | 逐文件存在性、备份 SHA-256、.env 起止 SHA-256 | 全部通过 |

本轮后续补强后，API 单元 16 套 96/96、M2 离线 HTTP 集成 1 套 12/12、Web 单元 9 套 39/39，合计 **26 套、147 项通过，0 失败，0 跳过**。比续接前 125 项增加 22 项。单元及集成中的厂商、仓库、Bull 等替身均为离线验证，不是 JitWord 真实联调。HTTP 集成使用真实 JWT 签发/验证及鉴权 Guard，CRM/Finance、PermissionService、DataScopeService 的查询结果使用替身，因此不证明真实组织数据库的数据范围计算已验收。

新增回归覆盖：多个账号独立签票、viewer 只读、越权拒绝、匿名/停用拒绝、缺失/归档绑定、来源拒绝、重复进入取新票、跨账号撤销拒绝、pending 阻断及重开降权、错误脱敏、批量队列失败、撤权竞态、jti 落库补偿、票据与会话过期、SDK 销毁卡住和保存失败提示。

首次新增集成夹具缺少 AuthUser 字段造成 TS2352，配置使用 require 触发 ESLint；均已修复并复跑通过。最初 Web CLI 参数入口不接受 outputFile，已改用 Vitest 直接入口并通过。当前没有遗留失败测试。**未执行**旧数据库 e2e、迁移测试、真实 Webhook、真实票据兑换及协同；这是本轮执行边界，不能记成通过。

## 6. 厂商资料缺口

本轮只读重新获取 [官方接入页](https://inner.jitword.com/) 与 [SDK manifest](https://inner.jitword.com/px-editor/iframe-sdk/manifest.json)，均 HTTP 200。未执行示例代码或发送携带密钥请求。现有正式资料支持当前用户 externalSubject、host authority、短期一次性 Ticket、sessionExpiresAt 和 revoke；没有据此猜测其他 API。

需厂商提供：

1. **服务端正文与版本契约**：按 docId 读取已持久化正文、按 revisionId 读取历史正文的 method/path、鉴权与 scopes、请求/响应 schema、错误码、版本列表分页与排序、版本 ID 稳定性；版本恢复接口、并发条件及恢复产生新版本的规则；服务端导出及其所对应的持久化版本。确认不存在版本必须报错，不能静默回退最新。
2. **保存确认契约**：contentChanged/saveStateChanged 的完整服务端事件示例、持久化成功条件、失败状态及序列规则；DocCRM 何时可确认保存、如何将 revision 与业务绑定和正文快照关联，如何验证断开并重开后的内容。编辑器通知不得替代 CRM 数据库保存确认。
3. **Webhook 验签契约**：签名原文的准确字节拼接、编码/摘要输出、原始 body 与传输编码规则、头解析及多签名规则、时间戳单位/容差/时钟偏差、密钥轮换标识、完整合法和篡改验签向量。仅知道 HMAC-SHA256 与头格式不足以实现。
4. **事件幂等契约**：完整 contentChanged/commentCreated 等载荷，tenant/provider/docId/revisionId/eventId 的定义和唯一范围，乱序与重复投递规则、重试与人工重放、成功/失败响应及超时要求。拿到后才能设计不重复入版本的持久处理链。
5. **批注与定位契约**：服务端读取/写入/解决批注，作者映射、只读/编辑隔离、原文引用与段落锚点、跨版本位置稳定性、恢复后批注处理及审计字段。
6. **会话失效证据**：当前部署版本对 revoke、重复兑换、过期、已建立协同长连接的强制失效语义及最大时延；正式部署 origin/profile/scopes 核对方式。公开文档描述的请求/建连拒绝时延不等于已有连接已即时断开。

## 7. 剩余真实联调与安全矩阵

| 场景 | 本轮证据 | 仍需真实验证 |
|---|---|---|
| 创建者/其他授权账号 | 离线独立身份与不同 Ticket 通过 | 同文档两会话协同、作者及光标 |
| 无权限/跨科室/只读 | 离线授权拒绝与只读 scopes 通过 | 真实组织数据范围、viewer 写入及批注写拒绝 |
| 权限被撤销 | 离线 pending、补偿、重开降权通过 | 旧 Ticket/旧会话/已连协同均失效及耗时 |
| Ticket 过期/重复使用 | 本地过期拒绝及每次取新票通过 | 远端同票二次兑换拒绝、过期与硬截止 |
| 文档绑定不存在 | 离线拒绝通过 | 真实绑定与远端不存在/归档边界 |
| 保存失败 | 中文错误组件测试通过 | 断网、上游失败、业务持久化失败及重开一致 |
| 版本/批注 | 仅现有 SDK 接入与静态审查 | 历史读取、恢复不覆盖旧版本、多用户定位/隔离/审计 |
| Webhook 重复/坏签名 | 无接收实现，继续拒绝；未知路由 404 不算验签测试 | 正式验签向量、原始 body、时间窗、幂等、防重放、失败日志与异常审计 |

T01—T15 的真实通过数仍为 **0/15**。无真实厂商联调，不能宣称跨账号真实协同、保存、版本、批注、Webhook 或远端撤权通过。

## 8. Git 最终状态与准确续接位置

分支 feature/m6-phase1-closeout；HEAD 427413fafa1ce743ac7d4df3caf11ba7927f57e2；本轮最终只读复核 Git 状态为 17 项已跟踪修改、14 项未跟踪文件，共 31 项。全部既有工作区成果保留；未暂存、未提交、未推送。

保存确认、追加式版本持久化、Webhook 事件账本、幂等、重试和失败恢复的内部设计稿已形成：docs/M2-JitWord-正文版本与Webhook实施设计.md。下一步先取得第 10 节所列厂商契约并继续保持关闭，再从 apps/api/src/jitword/jitword.client.ts 的 getRevisionContent/verifyWebhook 明确拒绝点续接，复用 documents 的业务绑定与 CRM RBAC；任何需要 DDL 的方案单独评审后再实施，不在当前阶段运行迁移。

本地复验命令：在 D:\AICRM 执行 pnpm --filter @doccrm/api test:m2:offline；不要用 pnpm test:integration 替代，该旧入口会迁移并重置测试库。

取得用户对真实启用的另行明确授权后，才可进入独立测试业务记录和两个独立 CRM 登录会话的 T01—T15；须补充只读用户、跨科室用户、管理员撤权及失败恢复，并取得服务端正文/版本与事件证据。当前不修改 .env、不启用 JitWord、不开展真实写入。

---

## 9. 2026-11-16 后续增量：上游 Host authority 响应校验

依据官方接入页与 SDK manifest，本轮继续补齐了一个可以由公开契约确定的安全缺口：原代码虽然在换票请求中发送 `permission.authority=host`，但没有校验上游实际返回的授权模式及范围。

本次修改：

- `apps/api/src/jitword/jitword.client.ts`：换票响应必须明确返回 `authority=host`、原申请的 `docId`、`origin` 和完整且无重复的 `scopes`；同时继续校验 Ticket、jti、TTL 与 sessionExpiresAt。
- 对 authority、文档、来源或 scopes 不匹配的响应，拒绝向 CRM 前端交付 Ticket；若上游已返回格式合法的 jti，则在服务端尝试撤销未交付的票据。
- `apps/api/src/jitword/jitword.client.spec.ts`：新增 Host authority、docId、origin、scope 缺失/扩张/重复及编辑权限响应测试。
- `apps/api/src/jitword/jitword-hardening.spec.ts`：补充新建文档请求必须使用当前用户 externalSubject 和 Host authority 的断言。
- `apps/api/test/m2-jitword-offline.e2e-spec.ts`：离线厂商响应夹具补齐官方响应字段，不再用不完整响应模拟真实协议。

验证结果：

- API 单元测试：16 套、96/96 通过。
- M2 离线 HTTP 集成：12/12 通过。
- Web 单元测试：9 套、39/39 通过（本轮重新执行）。
- `pnpm typecheck`、`pnpm lint`、`pnpm build`：通过。
- Vite 仍报告主 JS chunk 超过 500KB；构建成功，本轮未扩展为包体优化任务。

此增量只验证本地对上游响应的 fail-closed 处理，不代表真实 JitWord 已返回 Host authority，也不代表跨账号真实协同通过。真实联调仍为 **0/15**，M2 仍为 **BLOCKED**。未修改 .env，未执行数据库迁移，未调用真实鉴权/换票/创建/撤销接口，未提交或推送。

下一步仍需取得服务端正文/指定 revision、Webhook canonical signing input 与完整事件 payload 等正式契约；之后再设计追加式版本持久化和事件幂等，不猜测接口。详细模块边界、数据模型草案、事件处理流程、失败恢复和厂商问题清单见 [M2-JitWord 正文版本与 Webhook 实施设计](M2-JitWord-正文版本与Webhook实施设计.md)。
