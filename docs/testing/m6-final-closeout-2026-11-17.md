# DocCRM M6 修复与验收执行报告

2026-11-17（Asia/Shanghai），项目 `D:\AICRM`。本轮已实际修改代码并完成自动化验证，**M0～M6 仍不能宣称全部 PRD 完成，暂不建议开始无保留的整体验收**。可先对下列已验证业务开展分模块人工验收。

## 修复总表

表中API目录缩写均位于 `apps/api/src`；Vue页面位于 `apps/web/src/views/crm`，组件和services位于各自同名目录。完整当前文件清单见 `Git状态与修改清单.json`，逐项PRD状态见《PRD对照与剩余事项.md》。

| 模块 | 原问题 | 主要修改文件 | 修复内容 | 验证结果 |
|---|---|---|---|---|
| 工单负责人 | 控制器忽略搜索参数；先取100人再过滤 | operations/assignee-query.service.ts、ticket.service.ts、ticket.controller.ts | 有效角色、权限、限制性数据策略、部门/团队及父业务访问在SQL分页前过滤，COUNT/LIMIT返回正确total；保留分派提交时重新校验 | 155名已授权测试用户，搜索第155人、第8页、团队/部门筛选、多角色收窄和篡改参数；原工单完整流程套件通过 |
| 交付负责人 | 逐候选/团队查询、内存分页；新建负责人未完整验证父合同 | operations/delivery.service.ts、assignee-query.service.ts | 权限关系预聚合，SQL计算合法部门/团队元组并分页；创建负责人需读父合同及处理项目 | 超过501名前置用户的既有回归、新155人专项、额外部门/团队组合及交付改派通过 |
| 附件 | cleanup无定时调度、无清理完成检查点、无失败重试；崩溃上传可能遗留 | operations/ticket-attachments.service.ts、ticket-attachments.processor.ts、operations.module.ts | 复用Bull，60秒定时、指数退避；墓碑保留，成功/失败审计；24小时孤儿宽限、活跃/其他业务引用保护；文件删除失败不伪报业务删除失败，后台重试 | 真实临时文件、实际unlink失败、审计、幂等重复执行、真实Bull恢复任务均通过；未对开发库执行清理 |
| 工单关联选择 | 客户前50、联系人/合同前100；换客户残留交付关联 | TicketsView.vue、RemoteRecordSelect.vue、services/tickets.ts、finance.dto/service | 客户/联系人/合同/交付/接收人远程搜索分页；服务器排除VOID；切换父记录清空子关联；保留已选值、忽略旧请求 | Web组件搜索/第8页/保留选择/竞态/禁用客户测试及真实浏览器创建关联通过 |
| 交付合同 | 创建页固定取前100条 | DeliveryView.vue | 远程分页搜索SIGNED合同，权限和状态仍由后端校验 | 类型、构建、交付集成及远程组件回归通过 |
| 生命周期 | 审计只返回最近200条、操作人显示ID | lifecycle/closeout.service/dto/controller、CustomerLifecyclePanel.vue、services/closeout.ts | 服务端事件分页、搜索、total、姓名；保留既有业务记录分页和回款target追溯 | 221条审计访问第12页、姓名搜索；原跨页回款链接测试保持通过 |
| 续约 | 规则待确认导致主动阻断；并发达成存在死锁/重复成果风险 | operations/success-plan.service.ts、m6-round3.e2e-spec.ts、m6-final.e2e-spec.ts | 按用户确认：SIGNED/COMPLETED原合同可续约，允许已到期；拒绝草稿/VOID/跨客户/原合同作为结果；合同锁+READ COMMITTED串行归属校验，结果只属一个计划 | 到期合同进入执行；并发达成一个201、一个409；缺原合同、跨客户、相同原结果合同及重复归属拒绝 |
| 客户成功选择器 | 客户/原合同/成果合同仍受50/100限制 | CustomerSuccessView.vue、finance.dto/service | 客户、原合同、成果合同远程搜索分页；服务器筛选签署/完成状态并排除既有成果归属；更换客户清空关联 | 类型、Web测试、真实续约计划→跟进任务/商机浏览器回归通过 |
| M6协同文档 | 工单/交付/成功报告只停留在本地资料或缺入口 | documents/document-bindings.*、jitword-session.*、services/documents.ts、三类业务页面 | 复用既有绑定、当前actor授权、票据/快照流程；新增ticket/delivery/success；状态/改派/关系变化撤票，客户/合同/交付/工单及单用户撤销共享级联撤销相关会话 | 真实隔离DB的绑定、终态只读、父范围撤权、按actor撤权且不影响其他用户通过；真实SDK协作仍待验收 |
| 真实JitWord适配 | 实际厂商sessionExpiresAt为毫秒数，旧适配只接受字符串，真实出票被拒绝 | jitword/jitword.client.ts、jitword.client.spec.ts | 接受整数毫秒或合法ISO并归一化；继续要求与宿主请求硬截止完全相同，保留host/docId/origin/scopes/TTL所有校验；不合规票据补偿撤销 | 新增7项回归；实际凭据真实创建合成文档、出票、撤销均200，最终适配器鉴权通过；不保存票据/密钥 |
| AI客户分析 | 缺交付、工单反馈、人工健康/续约证据 | ai/business-insights.service.ts、ai.module.ts | 当前授权M6样本加入既有客户分析；明确manualHealth/manualAssessment和证据范围；依据引用再次校验权限；无Embedding/向量库/新依赖 | 真实授权业务快照包含交付、工单、人工健康证据；现有AI流程回归通过；真实模型调用为0 |
| 私有模型边界 | 用户限定新增业务数据不得发公网 | ai/private-model.*、ai-provider.service.ts、ai-workspace.service.ts、web/services/ai.ts | 调用前拒绝公网和任意DNS模型地址，只接受私有IP/回环，localhost固定回环；保留精确来源白名单、禁止跳转；中文PRIVATE_MODEL_REQUIRED提示 | 14个地址策略单元断言通过；开发库模型配置0条，未发送真实业务数据到模型 |
| 工程与文档 | 20号快照迁移未在往返断言中列出；离线模块缺新增依赖 | database/verify-migrations.ts、test-app.ts、m2离线夹具、API契约/OpenAPI/阶段状态 | 补四张快照表迁移断言和隔离测试清理；保持原离线断言；更新接口参数/类型/规则及真实联调记录 | 20迁移up→逐项down→up通过；OpenAPI重新导出190路径/247操作；无开发库迁移 |

## 真实测试报告

| 检查 | 最终实际结果 | 证据文件 |
|---|---|---|
| API单元 | **19套件，163/163通过** | evidence/api-unit-final.log |
| API完整集成 | **23套件，256/256通过** | evidence/integration-acceptance.log |
| 最后JitWord格式修复专项 | 文档/M2相关4套件，34/34通过 | evidence/jitword-integration-final.log |
| Web单元/组件/路由 | **13套件，66/66通过** | evidence/web-final.log |
| 浏览器七角色 | **7/7角色场景通过**：管理员、销售、主管、财务、交付、客户成功、自定义服务人员 | evidence/browser-roles/results.json |
| 浏览器真实业务 | **7/7流程组通过**：创建/关联、附件字节下载、跨账号转派受理、处理等待解决关闭、评价/统计/历史、成功计划、真实任务/商机联动 | evidence/browser-tickets-final/browser-results.json |
| TypeScript | pnpm typecheck通过（Shared/API/Web） | evidence/typecheck-final.log |
| ESLint | pnpm lint退出0，0错误/警告 | evidence/lint-final.log |
| API构建 | 通过 | evidence/api-build-final.log |
| Web构建 | 通过；仍有>500kB包体告警，未调低门限掩盖 | evidence/web-build-final.log |
| 迁移 | **20/20，up→逐项逆序down→up通过**，只用doccrm_migration_test | evidence/migrations.log |
| 开发库迁移状态 | **19/20**，M2DocumentSnapshots1794574000000待执行，仅只读核对 | evidence/dev-migration-status.log |
| JitWord公开预检 | 五端点200；开发配置仍disabled | evidence/jitword-preflight.log |
| JitWord实际适配器 | 真实合成文档创建、出票、撤销通过；不是完整SDK/业务验收 | evidence/jitword-contract-probe.json |
| 实际模型配置 | doccrm_dev配置0条；无可调用私有默认模型；真实模型调用0 | evidence/private-model-status.json |

API完整集成包含真实MySQL/Redis/Bull/FalkorDB的业务套件，以及明确标记的M2离线HTTP/快照套件。后者使用测试替身，不能当作厂商真实成功。单元和组件测试也使用必要替身。浏览器14组是7个角色访问/响应式场景加7组业务流程，并不等于16阶段L2C已逐角色完成全套人工验收。

测试数据库、Redis DB1、FalkorDB测试图与开发环境隔离；浏览器、导出和集成没有并行重置同一测试库。文件测试使用临时私有目录。未删除测试或降低权限断言；续约旧“待确认阻断”断言在用户确认后改为明确成功/冲突断言。

本轮实际定位并修复过SQL命名参数碰撞、MySQL优化阶段长耗时、续约锁顺序死锁、JitWord时间格式、离线依赖夹具和浏览器夹具来源/模块兼容问题；最终结果以上述最后日志为准。保留原UI样式，协同文档入口置于工单页签/客户成功折叠区，避免挤占既有详情。已检查桌面与390px截图，保存20张浏览器证据。

## 未完成事项与验收判断

| 类别 | 明确状态 |
|---|---|
| 代码已完成并已验证 | 表中M6修复、生命周期历史、续约确认规则、私有模型保护、真实时间格式适配及回归 |
| 代码存在但未真实外部联调完整闭环 | 当前登录用户经CRM→SDK的编辑/只读、两账号协作、保存/重开/CRM快照确认、权限撤销及异常恢复；不能用原生SDK“已保存”提示代替持久化核验 |
| 缺少配置无法验证 | 私有/本地真实模型未配置；AI健康分析、语义引用正确性及输出质量未验证。JitWord开发服务保持禁用，本轮只在独立进程进行真实适配器探测，未改.env |
| PRD要求仍未完整实现 | 模板变量创建及CRM回填文档；可信Webhook触发抽取/评论待办/评审推进；完整文档关系抽取与模型GraphRAG上下文。厂商验签原文/事件及指定版本接口未确认，不自造接口或签名 |
| 仍需生产级验收 | 完整L2C人工链路、全站所有按钮/页面、多部门大规模压力、图谱P95、备份恢复和生产安全验收 |

1. **M0～M6是否全部完成：否。** 核心业务及本轮修复有代码和测试证据，但上述PRD闭环与外部质量验收尚未完成。
2. **可进入人工验收：** CRM核心、审批/合同变更、财务/BI授权、交付、工单、生命周期历史、客户成功/已确认续约规则，可在已迁移的隔离环境先做分模块验收。
3. **仍需JitWord/模型联调：** SDK编辑、协作、保存/快照、完整撤权、Webhook/指定版本；真实私有模型客户健康分析、证据语义与完整图关系上下文。
4. **P0/P1：** 本轮未发现仍未修复的P0；仍有P1级验收阻断（PRD协同文档/AI图谱闭环缺口、私有模型未配置、开发库快照迁移待执行）。未进行完整生产渗透/压测，不能将“本轮未发现P0”解释为生产零风险认证。
5. **是否开始整体验收：** 暂不建议无保留开始；可进行已验证模块的人工验收，不应签署M0～M6全功能完成结论。

实际JitWord探测创建并复用一份明确标记的合成文档 `mwk53wqxebbmrgbty8g`，测试会话已撤销。保留该文档用于后续验收；未调用未确认的删除接口或删除真实业务文件。开发配置始终保持关闭。

## Git与已有工作保护

- 当前分支：`main`；HEAD：`4a47294e45a59dd55c2f238ed599c4e854b08ddf`；相对origin/main仍ahead 1。
- 当前Git已修改文件：**88**；未跟踪新增文件：**14**（包含最初用户的5个新增文件）。
- 未解决冲突：**0**；git diff --check：**通过**；测试生成无关文件：**0**。
- 未提交、未推送、未切换分支。完整逐文件状态见《Git状态与修改清单.json》。

初始52个已修改文件和5个新增文件全部保留：50个文件SHA-256逐字未变，7个在已有内容上增量修改。包依赖与pnpm-lock中的原有用户改动保留，本轮未新增依赖。保护清单提供初始/当前哈希和逐项状态。

没有reset --hard、clean -fd、restore .、stash覆盖、切分支、提交或推送。没有未解决冲突；没有测试噪音文件进入Git待交付清单。构建dist是既有忽略产物，日志和20张截图保存在本聊天outputs/evidence。仓库报告副本位于docs/testing/m6-final-closeout-2026-11-17.md。
