# DocCRM 全系统 UI 视觉升级验收报告

日期：2026-11-17（Asia/Shanghai）  
项目：`D:\AICRM`  
范围：现有 Vue 3 + TypeScript + TDesign Vue Next 的视觉和页面交互改造。

## 交付说明

已完成全局设计体系和各业务模块的界面改造。在线 JitWord 实际编辑保存、真实大模型服务仍需在相应服务启用后验收，不能将测试协议夹具当作线上集成成功。

实施前读取了 prd 下的《产品需求文档》《技术栈》《设计规范》，核对真实路由、权限菜单、共用页面、组件和 Git 工作区。原项目的个人 AI 配置工作保留。本次未执行 commit、push、checkout 或切换分支；未修改后端、服务接口、数据库 Schema/Migration、RBAC、审批状态机、上传、JitWord 换票、保存或 AI 调用机制。Logo、favicon、依赖清单均未改动。

## 设计与交互

- 主品牌蓝 #1769E0，辅助蓝 #168CE6，AI 橙 #FF9500；同步 TDesign 调色板和链接、聚焦、浅色背景别名。
- 淡蓝白页面背景、白色轻透明表面、16px 卡片圆角、9px 控件圆角、柔和阴影和统一间距。装饰全部由 CSS 实现，无新增图片、离线 HTML 或组件库。
- 顶部和侧栏固定，内容及菜单各自滚动；移动端抽屉导航保持原有权限过滤。
- 表头浅蓝灰、行高 60px、柔和分隔、横向表格滚动；金额使用等宽数字；标签保留明确文字。
- 统一标题、说明、筛选、空状态、加载、错误、弹窗与抽屉；所有已有点击事件、权限判断和来源证据保留。
- 客户类详情维持基础信息 → 协同文档 → 联系人与关系 → 任务与跟进 → 变更与审计 → 业务智能的顺序，原有全生命周期内容保留在末尾。
- 合同协同文档位于基础信息之后，默认优先展示，并在选中时加载；原有合同变更、内容版本和审计保留。
- 修正了原有可选 Boolean 属性隐式转为 false 导致本地资料区隐藏的问题；修复仅影响显示，上传仍受 canManage 和业务权限控制，并有回归测试。

## 页面完成情况

| 模块 | 完成内容与边界 |
| --- | --- |
| 全局框架 | 主题、导航、顶部栏、滚动、页面宽度及公共 TDesign 组件统一；AppLayout/AppSidebar 的路由和权限机制保留 |
| 工作台 | 欢迎区、四个 KPI、漏斗、行动清单、跟进时间线、真实近期文档及 AI 入口 |
| 文档资料库 | 本地/协同文档 Tab、检索筛选、文件图标、列表、关联、正文版本与批注 |
| 审批中心 | 我的待审批、我发起的、已处理、模板、详情及操作弹窗；使用真实接口总数，无硬编码统计 |
| 客户管理 | 共用列表、表格、详情、文档与关联分区；真实权限保留 |
| 线索管理 | 共用列表/详情及来源统计沿用统一体系；转化逻辑保留 |
| 商机管理 | 共用列表/详情、阶段看板、金额及文档布局；阶段计算保留 |
| 联系人管理 | 共用列表、表单、详情及关联布局；字段含义保留 |
| 财务管理 | 报价和回款列表、表单、版本、凭证与冲销展示；金额算法保留 |
| 合同管理 | 详情文档优先、财务状态、版本和变更分区；审批和回款流程保留 |
| JitWord | CRM 宿主卡片、状态、工具栏、版本及 >=700px 编辑区域；SDK 内部 DOM 和样式无新增干预；在线服务未启用 |
| 知识图谱 | G6 画布/节点/边配色、TDesign 详情抽屉；关闭持续动画，既有精简与数量限制保留 |
| AI 工作台 | 会话、提问、分析结果、证据、草稿和个人 AI 设置统一；人工确认与拒绝机制保留 |
| 业务智能 | 筛选、结果和建议操作分区；统一经营看板通过全局 TDesign 表面样式覆盖 |
| 客户运营 | 客户成功、工单、交付直接改造；公海去重与生命周期通过共用组件和全局样式覆盖 |
| 系统管理 | 用户、部门、角色、权限、审计直接改造；模型服务商与图谱同步通过共用表格/卡片/表单覆盖 |

公共组件中未单独修改源码的 PageToolbar、Timeline、UserAvatar、NotificationBell、FormDialog、ConfirmDialog、ErrorState 等，已检查并由共享 CSS/TDesign 变量统一；保留原有事件与数据逻辑。

## 验证结果

| 检查 | 最终结果 |
| --- | --- |
| pnpm --filter @doccrm/web typecheck | 通过 |
| ESLint | 通过。Web package 没有 lint 脚本，使用项目根 ESLint 检查前端及修改的浏览器脚本，max-warnings=0 |
| pnpm --filter @doccrm/web test | 13 个文件、67 项通过，包含新增文档显示/只读回归 |
| pnpm --filter @doccrm/web build | 通过；保留现有 G6/TDesign 大 chunk 提示，不以拆包改动扩大 UI 范围 |
| 七档响应式 | 30 个不同页面 × 7 个宽度，共 210 项通过；同时验证 document 和 app-content 无横向溢出 |
| 导航交互 | 桌面折叠、390px 抽屉打开、导航后关闭通过 |
| G6 专项交互 | 真实 CRM 关系投影、拖动、滚轮缩放、适应画布、节点选择与详情抽屉、七档宽度通过，运行时错误为 0 |
| JitWord | SDK 生命周期/权限恢复等现有单测通过；真实服务开关为 false，未进行线上编辑保存验收 |

宽度为 1920、1440、1366、1280、1024、768、390px。管理员与业务账号分开验收，未为展示页面放宽产品权限。管理员直接访问其无个人业务授权的页面出现重定向/403，已使用业务测试账号补齐相应页面；不是通过绕过权限取得页面。

现有浏览器 E2E 全部已执行。依赖固定端口的旧脚本通过临时副本重定向到隔离服务；原断言保留，开发数据库不用于验收写入。使用 doccrm_test、Redis DB 1 和独立合成账号。

| E2E 套件 | 最终结果 | 已通过检查数 / 未通过位置 |
| --- | --- | --- |
| CRM 冒烟 | 通过 | 22 |
| 销售视图 | 通过 | 5 |
| 财务 | 通过 | 13 |
| 审批 | 未通过 | quote detail submits a real approval and renders immutable line snapshot |
| 通知 | 未通过 | scheduled Bull deadline reminder appears with authorized business name |
| 文档 | 通过 | 5 |
| AI / 图谱 / 交付 / 公海 | 通过 | 9 |
| 工单 / 客户成功 | 通过 | 7 |

AI 套件的模型连接为既有协议夹具，业务、文档、队列、图谱和任务写入使用真实隔离基础设施。最终产品未引入 Mock 数据；模型协议通过不代表真实供应商生成能力已经验收。

## 未完成或需后续验收

- JitWord 实际在线编辑、协同、保存后重新打开核验、Webhook 的完整线上链路：当前 JITWORD_ENABLED=false，保留待验收，不宣称通过。
- 真实个人/企业大模型供应商的联网回答质量：本次验证页面和既有协议测试，未使用实际供应商凭据发起付费生成。
- 审批 E2E 未通过：报价详情提交真实审批阶段，接口返回 code=40400“业务记录不存在或无权查看”。未修改业务接口、权限或审批状态机以绕过此失败。
- 通知 E2E 未通过：scheduled Bull deadline reminder appears with authorized business name。在轮询窗口内未收到后台到期提醒；消息中心本身可以登录和打开。未为测试成功而修改队列或业务机制。

没有遗漏而未做设计体系覆盖的已路由页面；“界面覆盖完成”与上述外部服务/后台任务的验收结论分开记录。

## 修改及新增文件清单

共 45 个代码/测试文件，另新增本报告。以下路径均相对于项目根目录；点击可打开实际文件。

| 类型 | 文件 | 本次作用 |
| --- | --- | --- |
| 修改 | [apps/web/src/assets/styles/tokens.css](<D:/AICRM/apps/web/src/assets/styles/tokens.css>) | 品牌及 TDesign 调色板别名、蓝白背景、圆角、间距、阴影、控件尺寸 |
| 修改 | [apps/web/src/assets/styles/global.css](<D:/AICRM/apps/web/src/assets/styles/global.css>) | TDesign 表格、标签、输入聚焦、弹窗、抽屉、分页及管理员筛选适配 |
| 修改 | [apps/web/src/assets/styles/crm.css](<D:/AICRM/apps/web/src/assets/styles/crm.css>) | 固定框架与独立滚动、导航选中态、指标卡、漏斗、时间线和详情共用样式 |
| 修改 | [apps/web/src/components/crm/StatCard.vue](<D:/AICRM/apps/web/src/components/crm/StatCard.vue>) | 可配置的 TDesign 图标底板、配色、等高卡片与数据层级 |
| 修改 | [apps/web/src/components/crm/EmptyState.vue](<D:/AICRM/apps/web/src/components/crm/EmptyState.vue>) | 统一 FileSearch 图标、标题、说明及空状态留白 |
| 修改 | [apps/web/src/components/crm/ApprovalStatusTag.vue](<D:/AICRM/apps/web/src/components/crm/ApprovalStatusTag.vue>) | 审批标签尺寸统一 |
| 修改 | [apps/web/src/components/crm/StatusTag.vue](<D:/AICRM/apps/web/src/components/crm/StatusTag.vue>) | 业务状态浅色标签及警告语义 |
| 修改 | [apps/web/src/components/crm/SearchInput.vue](<D:/AICRM/apps/web/src/components/crm/SearchInput.vue>) | 保持搜索事件并补齐无障碍名称 |
| 修改 | [apps/web/src/components/crm/FilterBar.vue](<D:/AICRM/apps/web/src/components/crm/FilterBar.vue>) | 统一筛选分组和换行 |
| 修改 | [apps/web/src/components/crm/DetailDrawer.vue](<D:/AICRM/apps/web/src/components/crm/DetailDrawer.vue>) | 统一详情抽屉宿主样式标识 |
| 修改 | [apps/web/src/components/crm/LoadingState.vue](<D:/AICRM/apps/web/src/components/crm/LoadingState.vue>) | 统一加载状态及可读状态提示 |
| 修改 | [apps/web/src/components/crm/ActivityFeed.vue](<D:/AICRM/apps/web/src/components/crm/ActivityFeed.vue>) | 时间线节点、不同跟进类型浅色标记 |
| 修改 | [apps/web/src/components/crm/AppHeader.vue](<D:/AICRM/apps/web/src/components/crm/AppHeader.vue>) | 账号下拉箭头统一；原有通知和账号事件保留 |
| 修改 | [apps/web/src/components/global/AppPageHeader.vue](<D:/AICRM/apps/web/src/components/global/AppPageHeader.vue>) | 标题、描述、面包屑和操作区层级；个人 AI 设置分组 |
| 修改 | [apps/web/src/views/WorkspaceView.vue](<D:/AICRM/apps/web/src/views/WorkspaceView.vue>) | CSS 欢迎区、真实 KPI 图标及七档响应式 |
| 修改 | [apps/web/src/components/crm/WorkspaceContextPanel.vue](<D:/AICRM/apps/web/src/components/crm/WorkspaceContextPanel.vue>) | 真实文档列表图标和浅橙 AI 分析入口分区 |
| 修改 | [apps/web/src/components/crm/LocalDocumentsPanel.vue](<D:/AICRM/apps/web/src/components/crm/LocalDocumentsPanel.vue>) | 正文检索、文件图标、筛选栏及文档列表视觉 |
| 修改 | [apps/web/src/components/crm/DocumentBindingsPanel.vue](<D:/AICRM/apps/web/src/components/crm/DocumentBindingsPanel.vue>) | 协同文档工具栏、关联卡片；修复可选布尔属性导致本地文档区隐藏的问题 |
| 修改 | [apps/web/src/components/crm/DocumentSnapshotsPanel.vue](<D:/AICRM/apps/web/src/components/crm/DocumentSnapshotsPanel.vue>) | 正文版本选择、比较和批注输入控件视觉 |
| 修改 | [apps/web/src/views/documents/DocumentLibraryView.vue](<D:/AICRM/apps/web/src/views/documents/DocumentLibraryView.vue>) | 本地/协同 Tab、业务筛选区域统一 |
| 修改 | [apps/web/src/views/crm/BusinessView.vue](<D:/AICRM/apps/web/src/views/crm/BusinessView.vue>) | 客户/联系人/线索/商机共用详情 Tab 顺序；保留全生命周期 Tab |
| 修改 | [apps/web/src/views/finance/FinanceView.vue](<D:/AICRM/apps/web/src/views/finance/FinanceView.vue>) | 金额等宽数字、版本和回款分区；合同协同文档排第二并默认显示、懒加载 |
| 修改 | [apps/web/src/views/approvals/ApprovalListView.vue](<D:/AICRM/apps/web/src/views/approvals/ApprovalListView.vue>) | 三类审批列表、分页和主要入口视觉 |
| 修改 | [apps/web/src/views/approvals/ApprovalDetailView.vue](<D:/AICRM/apps/web/src/views/approvals/ApprovalDetailView.vue>) | 业务快照、审批流程节点分区 |
| 修改 | [apps/web/src/views/approvals/ApprovalTemplatesView.vue](<D:/AICRM/apps/web/src/views/approvals/ApprovalTemplatesView.vue>) | 模板表格及流程配置视觉 |
| 修改 | [apps/web/src/components/crm/JitwordEditorDialog.vue](<D:/AICRM/apps/web/src/components/crm/JitwordEditorDialog.vue>) | CRM 宿主工具栏、状态和真实 CRM 版本标签；编辑区最小高度仍为 700px |
| 修改 | [apps/web/src/components/crm/GraphCanvas.vue](<D:/AICRM/apps/web/src/components/crm/GraphCanvas.vue>) | 浅色点阵画布、品牌节点色和低饱和连线；原有布局与交互逻辑保留 |
| 修改 | [apps/web/src/views/graph/KnowledgeGraphView.vue](<D:/AICRM/apps/web/src/views/graph/KnowledgeGraphView.vue>) | 节点详情 TDesign Drawer、工具栏、查询结果及响应式 |
| 修改 | [apps/web/src/views/ai/AiWorkspaceView.vue](<D:/AICRM/apps/web/src/views/ai/AiWorkspaceView.vue>) | 问题与结果分层、引用卡片、AI 橙辅助色、输入操作适配 |
| 修改 | [apps/web/src/views/ai/AiPersonalSettingsView.vue](<D:/AICRM/apps/web/src/views/ai/AiPersonalSettingsView.vue>) | 对齐统一卡片表面、圆角、阴影，保留个人配置逻辑 |
| 修改 | [apps/web/src/views/ai/BusinessIntelligenceView.vue](<D:/AICRM/apps/web/src/views/ai/BusinessIntelligenceView.vue>) | 筛选区域、建议操作区视觉 |
| 修改 | [apps/web/src/views/crm/CustomerSuccessView.vue](<D:/AICRM/apps/web/src/views/crm/CustomerSuccessView.vue>) | 人工评估和续约指标、业务记录卡片 |
| 修改 | [apps/web/src/views/crm/DeliveryView.vue](<D:/AICRM/apps/web/src/views/crm/DeliveryView.vue>) | 交付筛选、任务及记录分区 |
| 修改 | [apps/web/src/views/crm/TicketsView.vue](<D:/AICRM/apps/web/src/views/crm/TicketsView.vue>) | 工单指标、筛选及处理记录视觉 |
| 修改 | [apps/web/src/views/admin/UsersView.vue](<D:/AICRM/apps/web/src/views/admin/UsersView.vue>) | 管理筛选、分页、表单及小屏适配 |
| 修改 | [apps/web/src/views/admin/DepartmentsView.vue](<D:/AICRM/apps/web/src/views/admin/DepartmentsView.vue>) | 组织表单和成员操作区域适配 |
| 修改 | [apps/web/src/views/admin/RolesView.vue](<D:/AICRM/apps/web/src/views/admin/RolesView.vue>) | 角色列表、表单及分页视觉 |
| 修改 | [apps/web/src/views/admin/RoleDetailView.vue](<D:/AICRM/apps/web/src/views/admin/RoleDetailView.vue>) | 权限分组和角色摘要适配 |
| 修改 | [apps/web/src/views/admin/AuditLogsView.vue](<D:/AICRM/apps/web/src/views/admin/AuditLogsView.vue>) | 审计筛选、分页和表单视觉 |
| 修改 | [scripts/browser-documents.mjs](<D:/AICRM/scripts/browser-documents.mjs>) | 限定协同文档 Tab 导航定位，避免隐藏弹窗文字歧义 |
| 修改 | [scripts/browser-smoke.mjs](<D:/AICRM/scripts/browser-smoke.mjs>) | 更新为明确的 Tab 范围定位和现有文档服务提示 |
| 修改 | [scripts/browser-ai-graph.mjs](<D:/AICRM/scripts/browser-ai-graph.mjs>) | 适配实际 G6 画布并校验真实节点数；更新已有交付选择器文案 |
| 修改 | [apps/web/src/components/crm/DataTable.vue](<D:/AICRM/apps/web/src/components/crm/DataTable.vue>) | 统一空状态回退，保留所有业务插槽、表格属性和横向滚动 |
| 新增 | [scripts/browser-ui.mjs](<D:/AICRM/scripts/browser-ui.mjs>) | 新增可重用七档宽度、内容溢出、控制台及导航检查脚本 |
| 修改 | [apps/web/src/__tests__/documents.spec.ts](<D:/AICRM/apps/web/src/__tests__/documents.spec.ts>) | 新增默认显示本地文档、只读权限及显式隐藏回归测试 |
| 新增 | [docs/UI视觉升级验收报告.md](<D:/AICRM/docs/UI视觉升级验收报告.md>) | 修改、覆盖、测试、限制及 Git 交付记录 |

## 证据及复查

- [TypeScript 日志](<C:/Users/Administrator/Documents/ChatGPT/DocCRM 智联客户平台/.work/ui-upgrade/typecheck.log>)；[ESLint 日志](<C:/Users/Administrator/Documents/ChatGPT/DocCRM 智联客户平台/.work/ui-upgrade/lint.log>)；[单测日志](<C:/Users/Administrator/Documents/ChatGPT/DocCRM 智联客户平台/.work/ui-upgrade/unit-tests.log>)；[构建日志](<C:/Users/Administrator/Documents/ChatGPT/DocCRM 智联客户平台/.work/ui-upgrade/build.log>)。
- [管理员页面逐宽度结果](<C:/Users/Administrator/Documents/ChatGPT/DocCRM 智联客户平台/.work/ui-upgrade/visual-isolated/results.json>)；[业务页面逐宽度结果](<C:/Users/Administrator/Documents/ChatGPT/DocCRM 智联客户平台/.work/ui-upgrade/visual-business/results.json>)；[G6 真实关系交互结果](<C:/Users/Administrator/Documents/ChatGPT/DocCRM 智联客户平台/.work/ui-upgrade/graph-interactions/results.json>)。
- [真实业务工作台 1440px 截图](<C:/Users/Administrator/Documents/ChatGPT/DocCRM 智联客户平台/.work/ui-upgrade/visual/_workspace-1440.png>)；[390px 工作台截图](<C:/Users/Administrator/Documents/ChatGPT/DocCRM 智联客户平台/.work/ui-upgrade/visual-isolated/_workspace-390.png>)；[AI 工作台截图](<C:/Users/Administrator/Documents/ChatGPT/DocCRM 智联客户平台/.work/ui-upgrade/visual-business/_ai-1440.png>)；[审批列表手机截图](<C:/Users/Administrator/Documents/ChatGPT/DocCRM 智联客户平台/.work/ui-upgrade/visual-business/_approvals_inbox-390.png>)。
- 源文件改造前备份：[baseline 目录](<C:/Users/Administrator/Documents/ChatGPT/DocCRM 智联客户平台/.work/ui-upgrade/baseline>)。按文件记录原始哈希并在首次写入前校验，避免覆盖准备期间发生的用户修改。
- 新增 [scripts/browser-ui.mjs](<D:/AICRM/scripts/browser-ui.mjs>) 可指定 UI_BASE、UI_EMAIL、UI_PASSWORD、PLAYWRIGHT_MODULE_PATH、DOCCRM_BROWSER_OUTPUT；UI_BUSINESS=1 检查个人审批、AI 与客户成功页面。请使用具有相应真实权限的账号，默认主列表包含管理员页面，角色不匹配的重定向会作为失败报告。

## Git 交付状态

分支保持 main。本次仅本地修改，没有 commit、push、reset、checkout、stash 或自动切换分支。最终 git diff --check 通过。未改动后端、数据库、路由权限文件或 package.json/pnpm-lock.yaml。测试服务退出后关闭，原有开发服务不停止。
