export const AI_PERMISSIONS = {
  'ai:provider:read': '查看模型服务商',
  'ai:provider:manage': '管理模型服务商与密钥',
  'ai:provider:test': '测试模型连接',
  'ai:workspace:use': '使用 AI 工作台',
  'ai:logs:read': '查看本人模型调用记录',
} as const;
export const AI_PERSONAL_PERMISSIONS = ['ai:workspace:use', 'ai:logs:read'];
