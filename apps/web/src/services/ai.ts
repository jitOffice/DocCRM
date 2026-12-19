import { apiDelete, apiGet, apiPost, apiPut } from './http';
export interface AiProvider {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  hasKey: boolean;
  enabled: boolean;
  isDefault: boolean;
  temperature: number | null;
  maxTokens: number;
  tokenParameter: 'max_tokens' | 'max_completion_tokens';
  includeUsage: boolean;
  timeoutMs: number;
  retries: number;
  version: number;
}
export type PersonalAiProviderCode = 'deepseek' | 'kimi' | 'qwen';
export interface PersonalAiProvider {
  provider: PersonalAiProviderCode;
  label: string;
  description: string;
  apiBase: string;
  models: string[];
  configured: boolean;
  enabled: boolean;
  consentConfirmed: boolean;
  model: string;
  temperature: number;
  updatedAt: string | null;
}
export interface PersonalAiSettings {
  enabled: boolean;
  activeProvider: PersonalAiProviderCode | null;
  activeProviderLabel: string | null;
  providers: PersonalAiProvider[];
}
export interface PersonalAiProviderInput {
  model: string;
  apiKey?: string;
  temperature: number;
  consentAccepted: boolean;
}
export interface AiCall {
  id: string;
  model: string;
  purpose: string;
  status: string;
  durationMs: number;
  attempts: number;
  promptTokens: number | null;
  completionTokens: number | null;
  errorCode: string | null;
  createdAt: string;
}
export interface AiEvidence {
  sourceType?: 'document' | 'business';
  snapshot?: BusinessSnapshot;
  ref: string;
  documentId: string;
  chunkId: string;
  ordinal: number;
  name: string;
  locator: string;
  version: number;
  businessType: string;
  businessId: string;
}
export interface BusinessSnapshot {
  kind: string;
  id: string;
  name: string;
  metrics: { label: string; value: string; type: 'FACT' | 'CALCULATION' }[];
  scopeNote: string;
  customerId?: string;
}
export interface AiRun {
  id: string;
  conversationId: string;
  question: string;
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  answer: string;
  evidence: AiEvidence[];
  steps: { tool: string; label: string; status: string; durationMs?: number; count?: number }[];
  model: string | null;
  verified: boolean;
  accessRestricted?: boolean;
  filters?: { analysisType?: string; analysisId?: string; [key: string]: unknown };
  retrievalMs: number | null;
  errorCode: string | null;
  createdAt: string;
}
export interface AiDraft {
  id: string;
  runId: string;
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED';
  payload: {
    name: string;
    dueAt: string;
    priority: string;
    customerId?: string;
    description?: string;
  };
  resultId: string | null;
  updatedAt: string;
}
export interface AiSimilarTask {
  id: string;
  name: string;
  status: string;
  dueAt: string;
  description: string;
  similarity: number;
  reason: 'SAME_AI_SOURCE' | 'SIMILAR_CONTENT';
}
export interface AiTaskSuggestion {
  suggestionId: string;
  runId: string;
  conversationId: string;
  generatedAt: string;
  model: string | null;
  name: string;
  customerId: string | null;
  customerName: string | null;
  reason: string;
  goal: string;
  executionSteps: string[];
  completionCriteria: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH';
  priorityReason: string | null;
  evidenceRefs: string[];
  description: string;
  evidence: AiEvidence[];
  similarTasks: AiSimilarTask[];
}
export interface AiTaskSource {
  aiCreated: boolean;
  taskId?: string;
  runId?: string;
  conversationId?: string | null;
  createdAt?: string;
  accessRestricted?: boolean;
  message?: string;
  question?: string;
  answer?: string;
  model?: string | null;
  suggestion?: {
    name: string;
    customerId: string | null;
    reason: string;
    goal: string;
    executionSteps: string[];
    completionCriteria: string;
    priority: 'LOW' | 'MEDIUM' | 'HIGH';
    priorityReason: string | null;
    evidenceRefs: string[];
  } | null;
  finalContent?: {
    name?: string;
    dueAt?: string;
    priority?: string;
    customerId?: string | null;
    description?: string | null;
  } | null;
  evidence?: AiEvidence[];
  suggestionSummary?: string | null;
  descriptionAdopted?: boolean;
}
export const AI_ERROR_LABELS: Record<string, string> = {
  NO_DEFAULT_PROVIDER: '请先打开 AI 设置，配置并启用一个模型服务商',
  PRIVATE_MODEL_REQUIRED:
    '系统默认模型只允许使用本地或私有地址；如需云服务，请在 AI 设置中单独配置并确认',
  PROVIDER_AUTH: '服务商认证失败，请检查密钥',
  PROVIDER_RATE_LIMIT: '服务商调用频率受限',
  PROVIDER_HTTP_ERROR: '服务商请求失败',
  PROVIDER_NETWORK: '无法连接模型服务商',
  PROVIDER_TIMEOUT: '模型调用超时',
  INVALID_RESPONSE: '模型响应格式不正确',
  EMPTY_RESPONSE: '模型未返回有效内容',
  INVALID_STREAM: '模型流式响应格式不正确',
  INCOMPLETE_STREAM: '生成连接中断，已保留收到的内容',
  PROVIDER_STREAM_ERROR: '服务商生成中断',
  CANCELLED: '已终止生成',
  PROVIDER_UNAVAILABLE: '模型服务商不可用',
  RESPONSE_LIMIT: '模型响应超过处理上限',
  OUTPUT_LIMIT: '输出已达到模型长度上限',
  EVIDENCE_REVOKED: '证据授权已变化，请重新检索',
  INVALID_CITATIONS: '引用校验未通过，结果保留为未验证草稿',
  INTERRUPTED: '任务执行中断，已保留已有内容',
};
export const aiApi = {
  businessOptions: (kind: string, q = '', signal?: AbortSignal) =>
    apiGet<{
      items: { id: string; name: string }[];
      total: number;
      hasMore?: boolean;
    }>('/ai/business/options', {
      params: { kind, q },
      signal,
    }),
  businessSnapshot: (kind: string, id: string) =>
    apiGet<BusinessSnapshot>(`/ai/business/${id}`, { params: { kind } }),
  conversations: (page = 1) =>
    apiGet<{ items: { id: string; title: string; createdAt: string }[]; total: number }>(
      '/ai/conversations',
      { params: { page, pageSize: 50 } },
    ),
  runs: (id: string, page = 1) =>
    apiGet<{ items: AiRun[]; total: number }>(`/ai/conversations/${id}/runs`, {
      params: { page, pageSize: 20 },
    }),
  ask: (question: string, conversationId?: string, filters?: unknown) =>
    apiPost<AiRun>('/ai/runs', { question, conversationId, filters }),
  regenerate: (id: string) => apiPost<AiRun>(`/ai/runs/${id}/regenerate`),
  run: (id: string) => apiGet<AiRun>(`/ai/runs/${id}`, { silent: true }),
  cancel: (id: string) => apiPost<AiRun>(`/ai/runs/${id}/cancel`),
  tools: () => apiGet<{ name: string; label: string; writesBusiness: boolean }[]>('/ai/tools'),
  drafts: (id: string) => apiGet<{ items: AiDraft[] }>(`/ai/runs/${id}/drafts`),
  createTask: (id: string, body: unknown) =>
    apiPost<{ taskId: string; reused?: boolean; task?: Record<string, unknown> }>(
      `/ai/runs/${id}/tasks`,
      body,
    ),
  suggestTask: (id: string) => apiPost<AiTaskSuggestion>(`/ai/runs/${id}/task-suggestion`),
  taskSource: (taskId: string) => apiGet<AiTaskSource>(`/ai/tasks/${taskId}/source`),
  createDraft: (id: string, body: unknown) => apiPost<AiDraft>(`/ai/runs/${id}/drafts`, body),
  confirmDraft: (row: AiDraft) =>
    apiPost<AiDraft>(`/ai/drafts/${row.id}/confirm`, {
      confirmed: true,
      expectedUpdatedAt: row.updatedAt,
    }),
  rejectDraft: (id: string) => apiPost<AiDraft>(`/ai/drafts/${id}/reject`),
  personalSettings: () => apiGet<PersonalAiSettings>('/ai/personal-settings'),
  savePersonalProvider: (provider: PersonalAiProviderCode, body: PersonalAiProviderInput) =>
    apiPut<PersonalAiSettings>('/ai/personal-settings/' + provider, body),
  testPersonalProvider: (provider: PersonalAiProviderCode, body: PersonalAiProviderInput) =>
    apiPost<{ success: boolean; model: string; message: string }>(
      '/ai/personal-settings/' + provider + '/test',
      body,
      { timeout: 25000 },
    ),
  activatePersonalProvider: (provider: PersonalAiProviderCode) =>
    apiPost<PersonalAiSettings>('/ai/personal-settings/' + provider + '/activate'),
  disablePersonalProviders: () => apiPost<PersonalAiSettings>('/ai/personal-settings/disable'),
  removePersonalProvider: (provider: PersonalAiProviderCode) =>
    apiDelete<PersonalAiSettings>('/ai/personal-settings/' + provider),
  providers: () => apiGet<{ items: AiProvider[] }>('/ai/providers'),
  saveProvider: (body: unknown, id?: string) =>
    id
      ? apiPut<AiProvider>(`/ai/providers/${id}`, body)
      : apiPost<AiProvider>('/ai/providers', body),
  setDefault: (id: string) => apiPost<AiProvider>(`/ai/providers/${id}/default`),
  testProvider: (id: string) =>
    apiPost<{ success: boolean; errorCode?: string }>(`/ai/providers/${id}/test`, undefined, {
      timeout: 370000,
    }),
  calls: (page = 1) =>
    apiGet<{
      items: AiCall[];
      total: number;
      totals: {
        calls: string;
        promptTokens: string | null;
        completionTokens: string | null;
        unknownUsageCalls: string;
      };
    }>('/ai/calls', { params: { page, pageSize: 20 } }),
  availability: () =>
    apiGet<{ ready: boolean; model?: string | null; reason?: string | null }>('/ai/availability'),
};
