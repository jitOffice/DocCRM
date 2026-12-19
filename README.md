<h1 align="center">
  <img src="apps/web/public/doccrm-logo.png" alt="DocCRM Logo" width="52" valign="middle" />
  DocCRM 智联客户平台
</h1>

<p align="center"><strong>让客户经营更智能，让业务关系更清晰，让文档协作更高效。</strong></p>

<p align="center">
  面向企业的 AI-Native 协同文档 CRM，连接客户经营、合同回款、智能分析与客户服务。
</p>

<p align="center">
  <a href="https://github.com/jitOffice/">GitHub 开源主页</a> ·
  <a href="apps/web/public/website.html">产品官网源码</a> ·
  <a href="docs/product/DocCRM_产品技术文档.html">产品技术文档</a> ·
  <a href="#快速开始">快速开始</a>
</p>

<p align="center">
  <img alt="Vue 3" src="https://img.shields.io/badge/Vue-3.5-42b883?logo=vuedotjs&amp;logoColor=white" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&amp;logoColor=white" />
  <img alt="NestJS" src="https://img.shields.io/badge/NestJS-10-e0234e?logo=nestjs&amp;logoColor=white" />
  <img alt="MySQL" src="https://img.shields.io/badge/MySQL-8.4-4479a1?logo=mysql&amp;logoColor=white" />
  <img alt="Redis" src="https://img.shields.io/badge/Redis-7.4-dc382d?logo=redis&amp;logoColor=white" />
  <img alt="FalkorDB" src="https://img.shields.io/badge/FalkorDB-Graph-6457c6" />
</p>

<p align="center">
  <img src="apps/web/public/site-shots/doccrm-dashboard-overview.webp" alt="DocCRM 经营工作台" width="100%" />
</p>
<p align="center"><sub>从客户资产、待跟进线索、商机趋势到待办任务，一个工作台掌握业务进展。</sub></p>

## 产品介绍

**DocCRM 不只是记录客户信息的 CRM，更是连接业务、知识与协作的客户经营平台。**

围绕客户全生命周期，将线索、客户、联系人、商机、报价、合同、审批、回款、交付、服务工单与续约管理组织在统一业务空间中。结合文档资料库、AI 工作台和业务关系图谱，帮助销售、管理、财务、法务和客户运营团队共享授权范围内的业务信息。

> 从发现商机到完成交付，从客户资料到智能分析，让业务信息真正关联起来。

**业务主线：** 线索 → 客户与联系人 → 商机 → 报价 → 合同与审批 → 回款 → 交付与服务 → 客户成功与续约。实际业务可按授权和业务场景选择相应环节，不要求所有记录经过同一条固定流程。

## 三大核心能力

### 01 · AI 智能工作台

让分散在客户记录、跟进信息和业务文档中的知识成为可利用的业务信息。

- 支持配置模型服务商与个人 AI 服务配置。
- 支持面向授权业务信息的智能问答、文档检索与证据引用。
- 支持客户分析、业务洞察与跟进任务建议；业务操作由用户确认。
- AI 结果作为辅助建议，不能替代人工决策。

<p align="center"><img src="apps/web/public/site-shots/ai.webp" alt="DocCRM AI 工作台" width="100%" /></p>

### 02 · 业务关系图谱

从孤立的业务记录走向可视化的关系网络，帮助团队了解客户与相关业务之间的联系。

- 关联客户、联系人、商机、合同及相关业务实体。
- 以图谱方式展示业务关系，支持图谱同步管理。
- 关系数据访问受业务权限与数据范围约束。

<p align="center"><img src="apps/web/public/site-shots/graph.webp" alt="DocCRM 业务关系图谱" width="100%" /></p>

### 03 · 文档协同与知识沉淀

以客户业务为入口管理资料，减少文件在不同系统之间反复传递。

- 业务文档绑定、附件管理、预览、检索与版本记录。
- 对接 JitWord 在线编辑器，提供协同文档操作入口。
- 按业务授权控制文档访问，保留版本与操作追溯能力。

<p align="center"><img src="apps/web/public/site-shots/jitword.webp" alt="JitWord 在线文档协同编辑" width="100%" /></p>

> AI、JitWord 的实际可用能力取决于模型或外部服务配置、授权及联调情况。截图为项目已有展示素材，不代表所有外部集成或生产验收已完成。

## 产品功能

| 功能模块 | 核心能力 |
| --- | --- |
| 工作台 | 个人待办、业务指标、经营概览与站内消息 |
| 客户经营 | 线索、客户、联系人、商机、跟进记录、任务、公海与去重 |
| 合同与回款 | 报价、合同、回款记录及相关审批 |
| 审批管理 | 审批模板、我的待审批、我发起的、我已处理的 |
| 文档与智能 | 文档资料库、AI 工作台、业务智能、业务关系图谱 |
| 经营分析 | 统一经营看板、销售及业务指标分析 |
| 客户运营 | 交付项目、服务工单、客户成功与续约 |
| 系统管理 | 团队、用户、角色、权限、模型服务商、图谱同步及操作审计 |

功能清单依据当前前端导航及后端模块整理。不同角色看到的菜单和可操作数据取决于实际授权。

<details>
<summary><strong>查看更多真实业务界面</strong></summary>

#### 客户管理

<img src="apps/web/public/site-shots/customers.webp" alt="客户管理" width="100%" />

#### 商机管理

<img src="apps/web/public/site-shots/opportunities.webp" alt="商机管理" width="100%" />

#### 客户文档资料

<img src="apps/web/public/site-shots/customer_docs.webp" alt="客户文档资料" width="100%" />

</details>

## Jit 产品生态

从文档编辑、知识管理到办公与数据可视化，探索更多企业数字化产品。以下为产品导航，不代表 DocCRM 已完成与每款产品的直接集成。

| 产品 | 产品定位 | 访问地址 |
| --- | --- | --- |
| **JitWord** | 即时文档与在线协同编辑 | [jitword.com](https://jitword.com/) |
| **JitKnow** | 企业知识管理 | [know.jitword.com](https://know.jitword.com/) |
| **JitOffice** | 办公产品 | [office.jitword.com](https://office.jitword.com/) |
| **PxCharts** | 数据表格与可视化 | [pxcharts.jitword.com](https://pxcharts.jitword.com/) |

## 技术架构

采用 pnpm Monorepo、前后端分离及模块化服务架构。

```mermaid
flowchart TD
    U["销售 / 管理 / 财务 / 法务 / 客户运营"] --> W["Vue 3 · TDesign Vue Next"]
    W --> A["NestJS REST API · JWT · RBAC"]
    A --> C["CRM / 审批 / 合同回款 / 客户运营"]
    A --> D["文档管理 / AI 工作台 / 关系图谱"]
    C --> M[("MySQL · TypeORM")]
    D --> M
    A --> R[("Redis · Bull 队列")]
    D --> G[("FalkorDB")]
    D --> F["本地文档存储"]
    D --> J["JitWord 服务（按配置启用）"]
    D --> L["AI 模型服务（按配置启用）"]
```

| 层级 | 技术选型 |
| --- | --- |
| 前端 | Vue 3.5、TypeScript 5.9、Vite 5、TDesign Vue Next、Pinia、Vue Router |
| 图谱展示 | AntV G6 |
| 后端 | NestJS 10、TypeORM 0.3、Swagger、class-validator |
| 业务数据库 | MySQL 8.4 |
| 缓存与异步任务 | Redis 7.4、Bull 4 |
| 图数据库 | FalkorDB 4.22 |
| 认证与授权 | JWT、Argon2id、RBAC、数据范围控制 |
| 工程与测试 | pnpm Workspace、ESLint、Prettier、Jest、Vitest、浏览器回归脚本 |

## 项目结构

```text
DocCRM
├── apps/
│   ├── web/                 # Vue 前端、官网及静态资源
│   └── api/                 # NestJS API、业务模块与数据库迁移
├── packages/
│   └── shared/              # 前后端共享类型与接口契约
├── infra/
│   └── docker/              # Redis / FalkorDB 基础设施
├── docs/                    # 产品、架构、部署、安全及测试文档
├── prd/                     # 产品需求资料
├── scripts/                 # 环境、迁移及测试工具
├── .env.example             # 环境变量示例
├── pnpm-workspace.yaml
└── README.md
```

## 快速开始

以下为仓库现有 Windows PowerShell 本地开发方案。首次初始化前请确认使用独立开发库，不要对生产库执行种子或迁移回滚。

### 1. 准备环境

- Node.js >=20 且 <25；pnpm 9.15.9（仓库声明）。
- MySQL 8.4 服务（默认本机 3306）。
- Windows + WSL2 + Docker Compose，用于 Redis 与 FalkorDB。

### 2. 安装依赖及配置

在已获取的项目根目录执行：

```powershell
pnpm install --frozen-lockfile
# 以下两条仅在对应 .env 不存在时执行，切勿覆盖现有配置
Copy-Item .env.example .env
Copy-Item infra/docker/.env.example infra/docker/.env
```

根据示例填写数据库连接、Redis、FalkorDB、JWT、刷新令牌 pepper 和开发管理员配置。两个环境文件的 Redis / FalkorDB 密码必须一致；真实密钥不得提交 Git。

可用以下命令生成随机密钥：

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

### 3. 启动基础设施并准备数据库

```powershell
pnpm infra:up
pnpm infra:ps
# 仅首次配置本地 MySQL 开发用户及数据库时执行
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/setup-mysql.ps1 -RootPassword '<MySQL root 密码>'
pnpm db:migrate
pnpm db:seed
```

可选：仅在独立开发环境中按需加载 CRM、财务和演示种子。

```powershell
pnpm db:seed:crm
pnpm db:seed:finance
pnpm db:seed:demo
```

### 4. 启动应用

```powershell
pnpm dev
```

| 服务 | 本机地址 |
| --- | --- |
| Web 前端 | http://127.0.0.1:5173 |
| API | http://127.0.0.1:3000/api/v1 |
| Swagger | http://127.0.0.1:3000/api/docs |
| 存活检查 | http://127.0.0.1:3000/health/live |
| 就绪检查 | http://127.0.0.1:3000/health/ready |
| 依赖诊断 | http://127.0.0.1:3000/health/dependencies |

开发管理员账号与密码来自本地 `SEED_ADMIN_EMAIL` 和 `SEED_ADMIN_PASSWORD` 配置。局域网开发可按需使用 `pnpm dev:lan`，仅在可信网络中开启。

完整说明：[Windows + WSL2 部署](docs/deployment/windows-wsl2-setup.md) · [故障排查](docs/troubleshooting.md)。

## 开发与质量检查

| 命令 | 用途 |
| --- | --- |
| `pnpm dev` / `pnpm dev:lan` | 开发启动 / 局域网开发启动 |
| `pnpm build` | 构建共享包、API 和 Web |
| `pnpm typecheck` | TypeScript 类型检查 |
| `pnpm lint` | ESLint 检查 |
| `pnpm test` | 前后端单元与组件测试 |
| `pnpm test:integration` | API 集成测试（独立测试数据库） |
| `pnpm db:show` | 查看数据库迁移状态 |
| `pnpm verify:migrations` | 独立迁移测试库的往返验证 |
| `pnpm jitword:preflight` | JitWord 接入预检 |
| `pnpm security:check` | 环境安全检查 |
| `pnpm ci` | 本地质量门禁 |

浏览器回归脚本覆盖导航、财务、消息、审批、文档、AI 图谱及服务工单等场景，详见根目录 `package.json`。测试和外部服务联调结果以对应报告为准。

## 安全与权限

- 通过服务端 JWT、RBAC 与数据范围校验限制业务访问，不能以隐藏菜单替代服务端鉴权。
- 密码使用 Argon2id 哈希，刷新令牌采用服务端哈希与轮换机制。
- AI 服务配置、JitWord 密钥及数据库凭据不得写入前端或公开仓库。
- 数据库结构通过 TypeORM Migration 管理，生产环境禁止随意执行回滚与演示种子。
- 关键业务操作记录审计信息，演示截图与数据应脱敏。
- AI 生成内容需要人工核对，外部模型接入须评估数据传输与授权风险。

## 技术文档

| 文档 | 说明 |
| --- | --- |
| [产品技术文档](docs/product/DocCRM_产品技术文档.html) | 产品功能、架构、技术栈和部署 |
| [系统架构](docs/architecture/system-architecture.md) | 模块与工程设计 |
| [数据库与迁移](docs/database/database-and-migrations.md) | 数据模型及迁移 |
| [API 契约](docs/api/api-contract.md) | 接口与响应约定 |
| [组织与权限](docs/m1-a-organization-permissions.md) | 角色及数据范围 |
| [审批管理](docs/m1-f-approvals.md) | 审批模块 |
| [JitWord 接入配置](docs/m2-jitword-configuration.md) | 文档协同配置 |
| [个人 AI 服务商配置](docs/个人AI服务商配置说明.md) | 模型服务配置 |
| [验收记录](docs/testing/m6-final-closeout-2026-11-17.md) | 阶段性测试与已知边界 |
| [CI 指南](docs/ci.md) | 工程质量门禁 |

## 开源与反馈

欢迎关注 [jitOffice GitHub 主页](https://github.com/jitOffice/)，交流产品使用、功能建议与技术问题。

当前仓库的公开地址及许可证以正式发布信息为准。本 README 不额外授予开源许可，也不将阶段测试结果视作生产级验收结论。

---

<p align="center"><strong>DocCRM · 智联客户平台</strong></p>
<p align="center">连接客户 · 连接知识 · 连接业务</p>
