# DocCRM 个人 AI 服务商配置说明

## 页面入口

登录 DocCRM 后，进入「AI 工作台」，点击标题区域右上角的「模型设置」按钮，在弹出的右侧抽屉中完成配置。

路由：`/ai`（旧路由 `/settings/ai` 保留兼容，会自动跳转到 AI 工作台并打开设置抽屉）

入口仅对具有 `ai:workspace:use` 权限的账号可见。当前销售、销售主管、售前、法务、交付、客户成功、财务及系统管理员角色沿用现有 AI 工作台权限。

## 支持的服务商

| 服务商 | 官方 API 基础地址 | 默认模型 |
|---|---|---|
| DeepSeek | https://api.deepseek.com/v1 | deepseek-chat |
| Kimi | https://api.moonshot.cn/v1 | kimi-k2.5 |
| 通义千问 | https://dashscope.aliyuncs.com/compatible-mode/v1 | qwen-plus |

模型名称以服务商账号实际可用列表为准，可在个人设置页面修改。API 基础地址由服务端固定，不接受浏览器自定义任意公网地址。

## 配置步骤

1. 打开「AI 工作台」右上角的「模型设置」抽屉。
2. 选择 DeepSeek、Kimi 或通义千问。
3. 填写模型名称和 API Key。
4. 阅读并勾选第三方数据传输说明。
5. 点击「测试连接」。
6. 测试成功后点击「保存并设为默认」。
7. 需要切换时，选择已保存的其他服务商，点击「切换到此模型」。

每个账号可保存多家服务商配置，但同一账号同一时刻只能启用一个个人默认模型。账号之间配置相互隔离。

## 密钥与数据安全

- API Key 只通过个人设置页面提交到 DocCRM 后端，不需要写入前端环境变量。
- API Key 使用现有 AES-256-GCM 密钥保险库加密后存入 `ai_provider` 表。
- 读取配置时只返回是否已配置，不返回密钥明文或密文。
- 默认加密主密钥文件位置：`D:\AICRM\var\keys\ai-provider.key`。
- `var/` 已在 Git 忽略规则中排除。换电脑或恢复数据库备份时，必须一并安全备份该文件；丢失后无法解密原有 API Key。
- 用户确认第三方数据传输后，AI 工作台才会使用个人云服务商处理当前用户有权限检索出的证据。
- 连接测试只发送固定的短测试提示，不发送客户、合同、工单或其他 CRM 业务资料。
- 个人云服务商只允许对应厂商官方 HTTPS 主机；禁止任意公网地址、端口、重定向及自定义 URL，以降低 SSRF 风险。
- 未配置个人云模型时，系统仅可沿用管理员配置的本地/私有默认模型；不会将用户的 CRM 资料自动转发到管理员配置的公有云地址。

## API 路由

| 方法 | 路由 | 用途 |
|---|---|---|
| GET | /api/v1/ai/personal-settings | 当前账号的服务商配置 |
| PUT | /api/v1/ai/personal-settings/:provider | 保存并启用当前账号配置 |
| POST | /api/v1/ai/personal-settings/:provider/test | 测试临时配置 |
| POST | /api/v1/ai/personal-settings/:provider/activate | 切换已保存服务商 |
| POST | /api/v1/ai/personal-settings/disable | 停用个人云模型 |
| DELETE | /api/v1/ai/personal-settings/:provider | 删除当前账号配置 |

所有个人设置路由从 JWT 当前用户身份取得 userId，不信任浏览器传入的用户归属。

## 数据库迁移

本功能新增迁移：

`M6PersonalAiProviders1794575000000`

该迁移为现有 `ai_provider` 表增加账号归属、服务商代码、第三方传输确认和软删除字段，并将默认模型唯一约束改为按账号隔离。

已在专用 `doccrm_migration_test` 数据库完成 21 项迁移 up / down / up 往返验证。该验证不代表开发库已执行迁移。正式使用个人 AI 设置前，需要在确认备份和维护窗口后，对目标开发库执行迁移。

## 当前边界

- 目前预设 DeepSeek、Kimi、通义千问三家官方云服务商。
- 自定义第三方 Base URL 尚未开放。
- 模型名称需由用户根据厂商账号权限填写或选择。
- 真实云端连接需要用户自行提供有效 API Key 并完成连接测试。
