import { formatCurrency } from './money';

const AMOUNT_FIELD_KEYS = new Set([
  'amount',
  'estimatedAmount',
  'totalAmount',
  'netAmount',
  'taxAmount',
  'unitPrice',
  'receivedAmount',
  'remainingAmount',
]);
const AMOUNT_METRIC_LABELS = new Set([
  '业务金额',
  '线索预估金额',
  '报价总额',
  '累计已收金额',
  '当前未收金额',
]);
const CNY_METRIC_LABEL = /（(?:CNY|人民币)）/;

export const DISPLAY_ENUM_LABELS: Record<string, string> = {
  ACTIVE: '正常跟进',
  INACTIVE: '已停用',
  DISABLED: '已停用',
  LOCKED: '已锁定',
  GOVERNMENT: '政府类客户',
  ENTERPRISE: '企业客户',
  PARTNER: '合作伙伴',
  INDIVIDUAL: '个人客户',
  OTHER: '其他',
  PROSPECT: '潜在客户',
  NEW: '新建',
  ASSIGNED: '已分配',
  FOLLOWING: '跟进中',
  QUALIFIED: '已确认资格',
  CONVERTED: '已转化',
  INVALID: '无效',
  DISCOVERY: '需求发现',
  QUALIFICATION: '资格确认',
  PROPOSAL: '方案报价',
  NEGOTIATION: '商务谈判',
  WON: '已成交',
  LOST: '未成交',
  DRAFT: '草稿',
  SENT: '已发送',
  ACCEPTED: '已验收',
  REJECTED: '已拒绝',
  EXPIRED: '已过期',
  SIGNED: '已签署',
  VOID: '已作废',
  PENDING: '待处理',
  PARTIAL: '部分收款',
  PAID: '已收款',
  RECEIVED: '已到账',
  REVERSED: '已冲销',
  OVERDUE: '已逾期',
  TODO: '待处理',
  IN_PROGRESS: '进行中',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
  LOW: '低优先级',
  MEDIUM: '普通优先级',
  HIGH: '高优先级',
  CALL: '电话沟通',
  VISIT: '客户拜访',
  MEETING: '会议沟通',
  EMAIL: '邮件沟通',
  PLANNED: '计划中',
  BLOCKED: '存在阻塞',
  SUBMITTED: '已提交',
  WAITING: '等待客户',
  RESOLVED: '已解决',
  CLOSED: '已关闭',
  AT_RISK: '存在风险',
  HEALTHY: '健康',
  ATTENTION: '需要关注',
  WATCH: '需要关注',
  UNKNOWN: '待评估',
  URGENT: '紧急',
  RECORDED: '已登记',
  RENEWAL: '续约',
  UPSELL: '增购',
  RETENTION: '客户维护',
  FACT: '业务记录',
  CALCULATION: '统计结果',
  SUCCESS: '成功',
  FAILURE: '失败',
  CNY: '人民币',
  USD: '美元',
  EUR: '欧元',
  JPY: '日元',
  HKD: '港币',
  SELF: '本人',
  TEAM: '所属团队',
  DEPARTMENT: '所属部门',
  SHARED: '已共享',
  ALL: '全部',
};

export const DECISION_ROLE_LABELS: Record<string, string> = {
  DECIDER: '决策者',
  DECISION_MAKER: '决策者',
  BUDGET_OWNER: '预算负责人',
  SPONSOR: '业务发起人',
  CHAMPION: '内部支持者',
  INFLUENCER: '影响者',
  USER: '实际使用者',
  TECHNICAL_EVALUATOR: '技术评估者',
  PROCUREMENT: '采购负责人',
  RISK_REVIEWER: '风险审核人',
  GATEKEEPER: '把关人',
};

const FIELD_LABELS: Record<string, string> = {
  name: '名称',
  position: '职位',
  department: '所属部门',
  departmentName: '所属部门',
  decisionRole: '联系人角色',
  isPrimary: '主要联系人',
  phone: '联系电话',
  email: '电子邮箱',
  description: '事项说明',
  status: '当前状态',
  stage: '业务阶段',
  priority: '优先级',
  dueAt: '截止时间',
  completedAt: '完成时间',
  type: '记录类型',
  content: '跟进内容',
  occurredAt: '跟进时间',
  feedbackRating: '客户评分',
  feedbackComment: '客户反馈',
  kind: '业务类型',
  manualHealth: '客户健康情况',
  manualAssessment: '评估说明',
  targetDate: '目标日期',
  firstResponseAt: '首次响应时间',
  resolvedAt: '解决时间',
  acceptedAt: '验收时间',
  dueDate: '到期日期',
  industry: '所属行业',
  source: '资料来源',
  customerType: '客户类型',
  riskLevel: '风险等级',
  qualification: '资格评估',
  amount: '金额',
  estimatedAmount: '预估金额',
  totalAmount: '总金额',
  probability: '已登记成交概率',
  expectedCloseDate: '预计成交日期',
  validUntil: '有效期至',
  signDate: '签署日期',
  receivedAmount: '已收金额',
  remainingAmount: '未收金额',
  currency: '币种',
  ownerName: '负责人',
  actorName: '操作人',
  recipientName: '通知对象',
  reason: '操作原因',
  assessment: '评估说明',
  reference: '凭证编号',
  version: '版本',
  progress: '完成进度',
  count: '数量',
  previousOwner: '原负责人',
  nextOwner: '新负责人',
  teamName: '所属团队',
  createdAt: '创建时间',
  updatedAt: '最近更新',
};

const INTERNAL_ID_FIELDS = new Set([
  'id',
  'uuid',
  'customerId',
  'businessId',
  'contactId',
  'contractId',
  'ownerId',
  'recordId',
  'resourceId',
  'actorId',
  'recipientId',
  'departmentId',
  'teamId',
  'projectId',
  'traceId',
  'requestId',
  'sessionId',
  'bindingId',
]);

const HIDDEN_METRIC_LABELS =
  /^(数据读取时间|.*分析范围|.*明细范围|可见近\s*200\s*条.*|.*指标)$/;

const BUSINESS_STATE_LABELS: Record<string, Record<string, string>> = {
  customer: { ACTIVE: '合作中', PROSPECT: '潜在客户', INACTIVE: '已停用' },
  lead: {
    NEW: '新线索',
    ASSIGNED: '已分配',
    FOLLOWING: '跟进中',
    QUALIFIED: '已确认资格',
    CONVERTED: '已转化',
    INVALID: '无效线索',
  },
  opportunity: {
    DISCOVERY: '需求发现',
    QUALIFICATION: '资格确认',
    PROPOSAL: '方案报价',
    NEGOTIATION: '商务谈判',
    WON: '已成交',
    LOST: '未成交',
  },
  quote: {
    DRAFT: '草稿',
    SENT: '已发送',
    ACCEPTED: '已接受',
    REJECTED: '已拒绝',
    EXPIRED: '已过期',
  },
  contract: {
    DRAFT: '草稿',
    SIGNED: '已签署',
    COMPLETED: '已履行',
    VOID: '已作废',
  },
  payment: {
    PENDING: '待收款',
    PARTIAL: '部分收款',
    PAID: '已收款',
    CANCELLED: '已取消',
  },
};

export function formatDisplayDateTime(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const raw = value instanceof Date ? value.toISOString() : value;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const date = new Date(raw);
  if (!Number.isFinite(date.getTime())) return '—';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(date)
    .replace(/\//g, '-');
}

export function displayCurrency(value: string | null | undefined): string {
  if (!value) return '—';
  return DISPLAY_ENUM_LABELS[value] || (/^[A-Z]{3}$/.test(value) ? '其他币种' : value);
}

export function displayEnum(
  value: string | null | undefined,
  fallback = '待确认',
): string {
  if (!value) return '—';
  if (DISPLAY_ENUM_LABELS[value]) return DISPLAY_ENUM_LABELS[value];
  if (DECISION_ROLE_LABELS[value]) return DECISION_ROLE_LABELS[value];
  return /^[A-Z][A-Z0-9_]{1,}$/.test(value) ? fallback : value;
}

export function humanizeDisplayText(input: string): string {
  return input
    .replace(
      /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})\b/g,
      (value) => formatDisplayDateTime(value),
    )
    .replace(/\b[A-Z][A-Z0-9_]{1,}\b/g, (value) => DISPLAY_ENUM_LABELS[value] || DECISION_ROLE_LABELS[value] || value)
    .replace(/\btrue\b/gi, '是')
    .replace(/\bfalse\b/gi, '否')
    .replace(/[（(]当前样本[）)]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function displayLeadSource(value: string | null | undefined): string {
  if (!value) return '未填写来源';
  const normalized = value.trim();
  const sourceLabels: Record<string, string> = {
    WEBSITE: '官方网站',
    WEB: '线上咨询',
    EXHIBITION: '展会活动',
    REFERRAL: '客户推荐',
    CUSTOMER_REFERRAL: '客户推荐',
    COLD_CALL: '电话拓展',
    TELEMARKETING: '电话拓展',
    PARTNER: '合作伙伴推荐',
    MARKETING: '市场活动',
    OTHER: '其他来源',
    DEMO_SEED_V1: '演示数据',
  };
  return sourceLabels[normalized] || (/^[A-Z][A-Z0-9_]{1,}$/.test(normalized) ? '其他来源' : normalized);
}

export function displayResourceType(value: string | null | undefined): string {
  if (!value) return '业务记录';
  const labels: Record<string, string> = {
    customer: '客户',
    contact: '联系人',
    lead: '线索',
    opportunity: '商机',
    task: '任务',
    activity: '跟进记录',
    quote: '报价',
    contract: '合同',
    payment: '应收计划',
    receipt: '回款记录',
    delivery: '交付项目',
    ticket: '服务工单',
    success: '客户成功计划',
    user: '用户',
    department: '组织',
    role: '角色',
    permission: '功能权限',
    document: '业务文档',
    file: '文件',
    approval: '审批记录',
  };
  return labels[value] || '业务记录';
}

function presentMetricLabel(label: string): string {
  if (/^客户联系人\s+.+$/.test(label)) return '联系人信息';
  if (/^客户待办任务\s+.+$/.test(label)) return '待办任务';
  if (/^客户跟进活动\s+.+$/.test(label)) return '跟进记录';
  if (/^交付记录\s+.+$/.test(label)) return '交付项目';
  if (/^服务工单与客户反馈记录\s+.+$/.test(label)) return '服务工单与客户反馈';
  if (/^人工客户健康与续约记录\s+.+$/.test(label)) return '客户健康与续约';
  const labels: Record<string, string> = {
    业务名称: '业务名称',
    当前业务状态: '当前状态',
    商机阶段: '商机阶段',
    '业务录入赢单概率（非 AI 预测）': '已登记的成交概率',
    '近 30 天活动数（当前样本）': '近30天跟进次数',
    '逾期未完成任务数（当前样本）': '逾期待办数',
    '进行中商机金额（CNY，当前样本）': '进行中的商机金额（人民币）',
    '已登记高风险商机数（当前样本）': '已标记高风险的商机数',
    '未收金额（CNY，当前样本）': '未收金额（人民币）',
    '逾期未收金额（CNY，当前样本）': '逾期未收金额（人民币）',
  };
  return labels[label] || humanizeDisplayText(label);
}

function presentMetricValue(
  value: string,
  label: string,
  businessKind?: string,
  currencyCode?: string,
): string {
  try {
    const parsed: unknown = JSON.parse(value);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const contextLabels: Record<string, Record<string, string>> = {
        联系人信息: { name: '联系人姓名', department: '所属部门' },
        待办任务: { name: '任务名称' },
        跟进记录: { name: '跟进主题' },
        交付项目: { name: '项目名称' },
        服务工单与客户反馈: { name: '工单名称' },
        客户健康与续约: { name: '计划名称' },
      };
      const contextual = contextLabels[label] || {};
      const fields = Object.entries(parsed as Record<string, unknown>)
        .filter(([key, item]) => {
          if (INTERNAL_ID_FIELDS.has(key) || /(?:token|secret|password|apiKey)/i.test(key)) return false;
          if (!FIELD_LABELS[key] || item === null || item === undefined || item === '') return false;
          if (typeof item === 'string' && isInternalIdentifier(item)) return false;
          return true;
        })
        .map(([key, item]) => {
          let display: string;
          if (typeof item === 'boolean') display = item ? '是' : '否';
          else if (key === 'currency') display = displayCurrency(String(item));
          else if (AMOUNT_FIELD_KEYS.has(key)) {
            const objectCurrency = (parsed as Record<string, unknown>).currency;
            display = formatCurrency(
              String(item),
              typeof objectCurrency === 'string' ? objectCurrency : currencyCode,
            );
          } else if (/(?:At|Date)$/.test(key)) display = formatDisplayDateTime(String(item));
          else if (key === 'decisionRole') display = DECISION_ROLE_LABELS[String(item)] || displayEnum(String(item));
          else display = humanizeDisplayText(String(item));
          return (contextual[key] || FIELD_LABELS[key]) + '：' + display;
        });
      return fields.length ? fields.join(' · ') : '详细内容请在对应业务记录中查看。';
    }
  } catch {
    // Values that are not JSON are ordinary business text.
  }
  const raw = value.trim();
  if (businessKind && label === '当前状态') {
    const state = BUSINESS_STATE_LABELS[businessKind]?.[raw];
    if (state) return state;
  }
  if (label === '客户类型' && DISPLAY_ENUM_LABELS[raw]) return DISPLAY_ENUM_LABELS[raw];
  return humanizeDisplayText(value);
}

export interface PresentedBusinessMetric {
  key: string;
  label: string;
  value: string;
  typeLabel: string;
}

export function presentBusinessMetrics(
  metrics: Array<{ label: string; value: string; type?: string }>,
  businessKind?: string,
): PresentedBusinessMetric[] {
  const recordCurrency = metrics.find((metric) => metric.label === '币种')?.value.trim();
  return metrics
    .filter((metric) => !HIDDEN_METRIC_LABELS.test(metric.label))
    .map((metric, index) => {
      const label = presentMetricLabel(metric.label);
      const currency = CNY_METRIC_LABEL.test(label) ? 'CNY' : recordCurrency;
      const value =
        AMOUNT_METRIC_LABELS.has(label) || CNY_METRIC_LABEL.test(label)
          ? formatCurrency(metric.value, currency)
          : presentMetricValue(metric.value, label, businessKind, currency);
      return {
        key: label + '-' + index,
        label,
        value,
        typeLabel: metric.type === 'CALCULATION' ? '统计结果' : '业务记录',
      };
    })
    .filter((metric) => metric.label && metric.value);
}

export interface DisplayEntry {
  label: string;
  value: string;
}

const AUDIT_FIELD_LABELS: Record<string, string> = {
  ...FIELD_LABELS,
  action: '操作内容',
  resourceType: '业务对象',
  resource: '业务对象',
  result: '操作结果',
  oldValue: '修改前',
  newValue: '修改后',
  before: '修改前',
  after: '修改后',
  actor: '操作人',
  amount: '金额',
  ip: '访问来源地址',
  archiveReference: '归档编号',
  expectedVersion: '操作时版本',
};

function isInternalIdentifier(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(value) ||
    /^[0-9a-f]{24,}$/i.test(value) ||
    /^\d{10,}$/.test(value);
}

export function presentAuditMetadata(metadata: unknown): DisplayEntry[] {
  if (metadata === null || metadata === undefined || metadata === '') return [];
  let parsed: unknown = metadata;
  if (typeof metadata === 'string') {
    try {
      parsed = JSON.parse(metadata) as unknown;
    } catch {
      return [{ label: '变更说明', value: humanizeDisplayText(metadata) }];
    }
  }
  if (!parsed || typeof parsed !== 'object') {
    return [{ label: '变更说明', value: humanizeDisplayText(String(parsed)) }];
  }
  const entries: DisplayEntry[] = [];
  const visit = (value: unknown, prefix?: string) => {
    if (!value || typeof value !== 'object') {
      if (value === null || value === undefined || value === '') return;
      if (typeof value === 'string' && isInternalIdentifier(value)) return;
      if (typeof value === 'string' && /(?:token|secret|password|apiKey)/i.test(prefix || '')) return;
      const label = prefix || '其他信息';
      const display =
        typeof value === 'boolean' ? (value ? '是' : '否') :
        typeof value === 'string' ? humanizeDisplayText(value) :
        String(value);
      entries.push({ label, value: display });
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) visit(item, prefix);
      return;
    }
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (INTERNAL_ID_FIELDS.has(key) || /(?:token|secret|password|apiKey|traceId|requestId)/i.test(key)) continue;
      const label = AUDIT_FIELD_LABELS[key] || (
        ['previousOwner', 'nextOwner'].includes(key)
          ? key === 'previousOwner' ? '原负责人' : '新负责人'
          : undefined
      );
      if (child && typeof child === 'object') visit(child, label || prefix || '业务变更');
      else visit(child, label || prefix || '变更内容');
    }
  };
  visit(parsed);
  return entries.slice(0, 40);
}
