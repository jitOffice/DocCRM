# JitWord 迁移测试报告

日期：2026-11-17（Asia/Shanghai）。所有“通过”均限于下列实际执行范围。本轮没有启用真实 JitWord，没有读取或输出真实密钥，没有执行 DocCRM 数据库 Migration 或重置。

## 实际结果

| 范围 | 结果 | 真实依赖范围 |
|---|---|---|
| 新快照 API 单元 | 21/21 通过 | 真实文件、DOCX ZIP/解析/哈希；内存仓储、队列及厂商替身 |
| 新快照 Nest HTTP 集成 | 3/3 通过 | 真实 HTTP/路由/参数管道；鉴权夹具，内存仓储，无业务库 |
| 既有相关 API 单元回归 | 49/49 通过 | document-parser、document-bindings-m2、jitword.client、jitword-session、jitword-hardening |
| 既有 M2 HTTP/JWT 回归 | 12/12 通过 | 真实 Nest HTTP、JWT guard、用户换票链；DB/Redis/Bull/vendor 替身 |
| 前端定向回归 | 19/19 通过 | documents 5、jitword-editor 10、document-snapshots 4；Vue/jsdom 与 SDK/请求替身 |
| 浏览器组件烟测 | 7/7 交互通过 | 本机 Edge 无头浏览器、实际 Vue 组件、明确的离线数据夹具；无真实业务库或厂商 |
| JitArchives 源功能验证 | 38/38 通过 | 当前源码重新编译到独立目录，jitword.e2e + jitword-origin；隔离 SQLite/文件；阻断外部网络及私有配置读取 |
| MedDoc 源功能验证 | 64/64 通过 | document-version 30、jitword.service 24、collab-presence 10；禁用默认 dotenv/test-db setup，纯单元/临时文件 |
| API 类型检查 | 通过 | tsc -p tsconfig.typecheck.json --noEmit --incremental false |
| API 生产源码编译 | 通过 | tsc -p tsconfig.build.json，输出到独立工作目录；未启动 AppModule |
| Web 类型检查 | 通过 | vue-tsc tsconfig.app.json 与 tsc tsconfig.node.json |
| Web 生产构建 | 通过 | Vite 使用 envDir:false 配置；有大分块提示，构建成功 |
| 本轮文件 ESLint / 格式 / Git whitespace | 通过 | 定向检查全部本轮代码文件；Prettier 使用项目现有配置；git diff --check |
| 新 MySQL Migration | 未执行 | 只生成/检查四个 CREATE TABLE、唯一索引、外键；没有实际 MySQL 连接 |
| 真实 Redis/Bull 故障恢复 | 未执行 | 只验证 durable 请求、入队失败、重试/租约控制逻辑，未验证真实队列基础设施 |
| 真实厂商 14 步浏览器验收 | 未执行，待联调 | 禁止将组件测试、厂商替身或源项目测试命名中的“真实”字样当成真机验收 |

目标项目定向 API 共 85 项通过，前端 19 项通过，浏览器 7 项交互通过；源项目相关测试共 102 项通过。没有运行整个项目所有测试，不能据此声称全项目回归完成。

## API 单元覆盖对照

| 要求 | 实际证据 |
|---|---|
| DOCX 导出与 SHA-256 | ticket→session→Bearer 导出 transport 测试；真实 ZIP、包部件、正文、体积限制；保存件和读取件 SHA 校验；空/伪造/超限失败 |
| 版本创建/读取/差异/恢复 | 实际临时 DOCX 文件，多版本读取、行差异、哈希防篡改、CRM 恢复新版本且保留原件；并发 expectedCurrentVersion 冲突 |
| 保存水位/幂等/乱序 | CRM 单调请求序号；同 eventKey 同请求；同 key 不同内容冲突；重复 Worker 和相同 Word 正文不多建版；旧序号不能覆盖新请求 |
| 保存确认 | 浏览器 saved 状态不直接入库；服务端正文与预期不同则拒绝创建；两次正文 XML 校验；CRM 状态与编辑器状态分开 |
| 失败补偿与恢复 | 文件写入后事务失败清理新件；导出失败撤销会话；自动尝试上限及手动重试；入队失败仍保留 MySQL 请求模型；租约过期重放及旧 Worker 令牌隔离 |
| 崩溃残留清理 | 清理超过 24 小时、专用目录内、无元数据的 UUID 文件；保留已提交版本 |
| 批注权限与提醒 | 原文 offset/quote 与固定版本核对；跨版本/越权拒绝；回复；实际调用 CRM notify 写入通知夹具，通知不含正文，资源范围关联保留 |
| 当前用户换票/动态复核/撤票 | 原 JWT HTTP 链和 session 回归；导出使用当前 actor，只读权限；范围收回、账号停用、合同只读状态阻断；导出结束独立撤销两个会话 |

源 MedDoc collab-save.service.spec.ts 和前端 jitword-qc-locator.spec.ts 本轮未运行；只读取其源码/测试/调用关系，不把它们标记成通过或成熟验收。MedDoc 保存服务没有 Bull 注入，本轮 Bull 使用 DocCRM 现有技术栈实现，不能描述成直接搬入一个并不存在的 MedDoc Bull Worker。

## HTTP 集成覆盖对照

| 场景 | 当前状态 |
|---|---|
| 客户关联合同文档 | 既有业务绑定路径保留；新 HTTP 使用合同绑定/授权夹具，真实客户→合同创建流程未执行 |
| 合同正文保存、多版本保存、历史恢复 | 真实路由和文件链离线通过；恢复只改变 CRM 快照 |
| 批注/提醒 | 创建/回复/读取/权限 HTTP 通过；通知 writer 单元通过；真实通知中心端到端未执行 |
| 跨账号、撤权阻断 | 真实 JWT/当前用户授权离线链通过；真实 MySQL/厂商跨账号未执行 |
| 重复事件与 Worker 失败恢复 | HTTP 重复键返回同请求、失败重试通过；真实 Bull/Redis 重启未执行 |

## 前端与浏览器覆盖

- 文档列表、在线编辑入口、账号失效、只读、导入既有流程保持回归通过。
- 保存状态明确区分“编辑器报告已保存”“CRM 取得/核验中”“CRM 正文已持久化为版本”。失败仅显示中文，不渲染上游 Axios/堆栈/私有详情。
- 浏览器实际点击验证：版本列表、详情/作者、文本差异、恢复增加新 CRM 版本、选中原文创建业务批注、定位高亮、撤权提示并清空旧列表。
- 浏览器夹具在脚本和 result.json 明确标为 OFFLINE_COMPONENT_BROWSER，realVendorAcceptance=false；不作为创建真实客户/合同、登录真实 JitWord、真实保存/撤票的替代验收。
- CRM 版本定位不表示当前编辑器段落定位；CRM 批注不表示 JitWord 原生批注同步。

## 可重复执行命令

在 D:\AICRM\apps\api 执行：

~~~powershell
pnpm exec jest --config jest-snapshots.config.cjs --runInBand
pnpm exec jest --config jest-m2-offline.config.cjs --runInBand
pnpm exec jest --config jest.config.cjs --runInBand --runTestsByPath src/documents/document-bindings-m2.spec.ts src/documents/document-parser.spec.ts src/jitword/jitword.client.spec.ts src/jitword/jitword-session.service.spec.ts src/jitword/jitword-hardening.spec.ts
pnpm exec tsc -p tsconfig.typecheck.json --noEmit --incremental false
~~~

在 D:\AICRM\apps\web 执行（专用配置禁用 .env 加载）：

~~~powershell
pnpm exec vitest run --config vite.snapshots.config.mjs
pnpm exec vue-tsc -p tsconfig.app.json --noEmit
pnpm exec tsc -p tsconfig.node.json --noEmit
~~~

在 D:\AICRM 执行浏览器离线组件测试：

~~~powershell
node scripts/browser-snapshots-offline.mjs
~~~

默认使用本机 Edge；可用 DOCCRM_BROWSER_EXECUTABLE 指定浏览器，DOCCRM_BROWSER_OUTPUT 指定截图和 result.json 目录。脚本只创建临时专用浏览器配置目录并清理自己的无头进程，不打开真实业务会话。

## 数据安全与剩余验证

新增 Migration：apps/api/src/database/migrations/1794574000000-M2DocumentSnapshots.ts。本轮未在 doccrm_dev 或其他 DocCRM 数据库应用，未重置或删除业务数据。环境没有可用 mysql/mysqld/docker 命令，因此独立 MySQL 验证留待专用环境完成，未读取开发库密钥绕过此限制。

真实厂商场景、完整富文档保真、原生 revision/批注同步、编辑器历史恢复、真实队列故障与独立 MySQL 并发/外键测试仍属于剩余验收。详细边界见 JitWord剩余厂商依赖清单.md。

环境加载记录：首次前端回归沿用了已有 Vite 配置，其 envDir 指向项目根，框架可能自动加载环境文件。没有查看或打印变量值，也没有修改 .env；后续前端验证及生产构建均使用 envDir:false 配置重新执行。该过程不能作为从未自动加载环境文件的证明。
