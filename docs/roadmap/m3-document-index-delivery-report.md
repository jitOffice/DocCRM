# DocCRM 本地文档索引阶段交付报告

日期：2026-11-15（Asia/Shanghai）。仓库 D:\AICRM。该报告记录本轮真实代码修改和阶段验证，**整个系统尚未完成**；未把文档索引当作完整 M3，也未宣称 M4/M5/M6/M2/M7 已完成。

## 本轮实现

- 本地文档上传、名称/分类、原文件哈希/大小/格式、业务归属、顺序版本链、并发保护、私有文件存储及下载。
- UTF-8 TXT、DOCX 主正文段落、XLSX 单元格文本/缓存值提取，带行/段/单元格来源位置。PDF 已评估，本轮无可靠解析依赖，明确拒绝，不伪造正文。
- Bull 4 解析、3 次指数退避重试、安全错误码、手动重试/重建、启动及定期调度恢复、generation 防旧任务覆盖、删除与文件清理恢复。
- MySQL FULLTEXT/ngram、关键词相关度、业务/分类/状态组合过滤、SQL 权限过滤后分页及计数；默认只使用版本链最新 READY 版本，历史版本可显式获取。
- 文档资料库路由 /documents；线索、客户、商机和合同详情复用本地文档面板，上传、改元数据、新版本、检索、原文定位、下载、重试/重建、删除均接真实 API。桌面表格与手机卡片沿用现有令牌和 TDesign。
- 正文抽屉挂载到 body，避免嵌套业务详情裁切，提供关闭按钮和 Esc；异步加载有请求代次校验，切换业务时不展示过期响应；证据文本通过 Vue 转义展示。

## 数据库与权限

新增迁移：1794563000000-M3LocalDocuments，仅新增 local_document、document_chunk，包含版本唯一约束、恢复/归属索引及 FULLTEXT ngram。9 个迁移在独立 doccrm_migration_test 完成 up → 逐项 down → up；真实集成使用 doccrm_test、Redis DB 1、doccrm_m0_test 图。没有对开发库执行新增迁移、回滚、Seed 或清空。

开发库只读核对：MySQL 8.4.13，ngram_token_size=2，既有 8 个迁移；sys_user=1，客户/联系人/线索/商机/报价/合同/付款计划/回款均为 0。local_document 尚未在开发库创建。运行新功能前，负责人须按原指令确认结构变更；确认后才执行 pnpm db:migrate。

读取和写入继承现有 CRM/Finance 业务功能权限与限制性 AND 数据范围。源业务归属变化立即影响文档搜索、总数、原文和下载；不因创建人身份保留访问。合同继续检查关联客户授权。未给 SYS_ADMIN/SALES 自动增授财务写权限，独立 FINANCE 规则不变。当前系统为单租户部署，完整多租户隔离仍待设计与实现。

## 接口与页面

新 API 均位于 /api/v1/documents/local：GET 列表、POST 上传、GET search、GET :id、PATCH :id、GET :id/chunks、GET :id/download、POST :id/reindex、DELETE :id。下载为附件字节流，其他接口沿用响应信封。详情见 docs/api/api-contract.md。

docs/api/openapi.json 已从隔离测试应用的真实控制器导出，包含当前 111 个路径及本轮 9 个操作；上传标记 multipart/binary，查询与元数据 DTO 已提供 Swagger 字段约束。

新增页面 /documents，扩展现有四类业务详情的“协同文档”页签。本轮没有新增 AI/图谱假页面或可用的占位按钮。

## 验证结果

| 检查                  | 结果                                                                                |
| --------------------- | ----------------------------------------------------------------------------------- |
| API 单元测试          | 11 套件，59 项通过；新增解析器安全/证据测试 12 项                                   |
| Web 测试              | 7 文件，28 项通过；新增组件测试 5 项                                                |
| 真实 API/基础设施集成 | 9 套件，88 项通过；新增文档链路 14 项                                               |
| 迁移                  | 9 个 up/down/up，通过；仅独立验证库                                                 |
| 类型检查              | shared/API/web 通过                                                                 |
| Lint                  | 全仓 eslint --max-warnings 0 通过                                                   |
| 构建                  | shared/API/web 通过；既有 TDesign 主包大于 500 KB 警告保留                          |
| 浏览器                | Playwright/Edge 5 类场景全部通过，见 browser-results.json；含手机卡片原文入口与关闭 |
| 安全门禁              | pnpm security:audit 通过现有门禁，不等于零漏洞                                      |

集成覆盖真实上传 → Redis/Bull → 解析 → MySQL FULLTEXT → 证据/原文件，另测跨用户、只读写入拒绝、部门范围、归属变化、非法参数/文件、版本冲突、最新可用版本、元数据并发、失败/手动重试、丢队列恢复、索引重建与删除后旧任务不复活。JitWord 相关测试明确使用隔离/替身，不代表真实联调。

全仓扫描：4 low、23 moderate、1 high、0 critical；生产依赖：11 moderate、0 high/critical。high 为既有 Vite/launch-editor 公告 GHSA-587h-7wmj-h5pm，沿用 ADR-0010 的端点阻断/回环/Host 白名单措施，未越权升级冻结 Vite。新增解析依赖没有新增锁定版本，锁文件只增加 API importer 的直接依赖声明。

本机系统 Node 24.14.0 低于既有传递依赖 nopt 的安装引擎要求。本轮依赖安装使用已存在的 Node 24.22.1，不改全局 PATH/Node 配置、不关闭 engine-strict；后续安装请在兼容的 Node 24 下执行 pnpm install --frozen-lockfile。

## 未完成与续接

1. M3-C Provider 管理（服务商/模型/安全密钥/默认模型/超时重试/用量日志）尚未实现。
2. M3-D/E/F 证据问答、多轮会话、终止保留输出、工具权限/人工确认及 AI 工作台尚未实现。不得把本轮检索称作 AI 回答。
3. M4 业务图谱、事务 Outbox、FalkorDB 增量投影、授权查询/交互图谱/管理仍未实现。
4. M5 业务智能尚未实现；M6 交付、工单、客户成功、公海/回收等缺口及完整 L2C 仍待开发。
5. M2 真实 JitWord 签票、跨账号协同、正文/版本、Webhook、撤权尚未联调，按要求继续延后。
6. M7 完整角色/安全/性能/E2E、部署/备份恢复、11 类最终交付资料未完成。本地文档手册不是全系统验收手册。
7. PDF/OCR、DOCX 页眉脚注/批注/复杂布局、XLSX 公式重算未实现；原文位置是提取文本位置，不是像素级版面定位。单字符关键词不支持，ngram_token_size=2。
8. 进程在文件写完而元数据未提交前崩溃可能留无引用文件；有保留期的孤立文件核对/清理、多节点共享存储验证、病毒扫描、上传配额/限流和大规模性能测试仍需补充。
9. 开发库新增迁移待负责人确认，未自动执行；不影响后续独立开发。

精确续接：先读 docs/roadmap/development-progress.md、remaining-development-plan.md 与 ADR-0014，保留所有未提交文件；在现有模块化单体上进入 M3-C，不重新创建文档索引模块。M3—M6 完成前不运行真实 JitWord 签票或 Webhook。

## 启动与人工核对

既有入口 pnpm infra:up / pnpm infra:ps / pnpm dev。新增迁移获确认后执行 pnpm db:migrate；默认文档目录 var/documents，可用 DOCUMENT_STORAGE_DIR 覆盖，不应暴露为静态目录。

阶段人工步骤：docs/testing/m3-local-documents-manual-check.md。独立浏览器回归 pnpm test:browser:documents，需已安装的 Playwright，并与其他真实集成测试串行运行。

当前分支 main，HEAD 与起点相同，修改保留在未暂存工作区；未 commit、push、切分支、reset 或 clean，未修改真实 .env，未输出凭据，未调用真实 JitWord。完整新增/修改清单见同目录 m3-file-manifest.md。
