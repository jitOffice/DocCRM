export const CRM_RESOURCES = [
  'customer',
  'contact',
  'lead',
  'opportunity',
  'task',
  'activity',
] as const;
export type CrmResource = (typeof CRM_RESOURCES)[number];
export const OPPORTUNITY_STAGES = [
  'DISCOVERY',
  'QUALIFICATION',
  'PROPOSAL',
  'NEGOTIATION',
  'WON',
  'LOST',
] as const;
export const CRM_LABELS: Record<string, string> = {
  DRAFT: '草稿',
  SENT: '已发送',
  ACCEPTED: '已接受',
  REJECTED: '已拒绝',
  EXPIRED: '已过期',
  SIGNED: '已登记线下签署',
  VOID: '已作废',
  PENDING: '待收款',
  PARTIAL: '部分收款',
  PAID: '已收齐',
  RECEIVED: '已核销',
  REVERSED: '已冲销',
  OVERDUE: '已逾期',
  ACTIVE: '合作中',
  INACTIVE: '已停用',
  PROSPECT: '潜在客户',
  NEW: '新线索',
  ASSIGNED: '已分配',
  FOLLOWING: '跟进中',
  QUALIFIED: '已合格',
  CONVERTED: '已转化',
  INVALID: '已无效',
  DISCOVERY: '需求发现',
  QUALIFICATION: '资格确认',
  PROPOSAL: '方案报价',
  NEGOTIATION: '商务谈判',
  WON: '已成交',
  LOST: '已丢单',
  TODO: '待处理',
  IN_PROGRESS: '进行中',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
  LOW: '低',
  MEDIUM: '中',
  HIGH: '高',
  CALL: '电话',
  VISIT: '拜访',
  MEETING: '会议',
  EMAIL: '邮件',
  OTHER: '其他',
  ENTERPRISE: '企业',
  PARTNER: '合作伙伴',
  GOVERNMENT: '政府机构',
};
export interface CrmRecord {
  id: string;
  name: string;
  ownerId: string;
  departmentId: string | null;
  teamId: string | null;
  createdAt: string;
  updatedAt: string;
  customerCode?: string;
  leadCode?: string;
  opportunityCode?: string;
  customerId?: string | null;
  leadId?: string | null;
  opportunityId?: string | null;
  contactId?: string | null;
  status?: string;
  stage?: string;
  customerType?: string;
  industry?: string | null;
  region?: string | null;
  shortName?: string | null;
  scale?: string | null;
  address?: string | null;
  website?: string | null;
  source?: string | null;
  description?: string | null;
  content?: string;
  type?: string;
  companyName?: string;
  contactName?: string;
  phone?: string | null;
  email?: string | null;
  position?: string | null;
  departmentName?: string | null;
  gender?: string | null;
  wechat?: string | null;
  decisionRole?: string | null;
  isPrimary?: boolean;
  amount?: string;
  estimatedAmount?: string;
  currency?: string;
  expectedCloseDate?: string | null;
  primaryContactId?: string | null;
  riskLevel?: string;
  competitor?: string | null;
  probability?: number;
  qualification?: string | null;
  nextFollowUpAt?: string | null;
  convertedCustomerId?: string | null;
  convertedContactId?: string | null;
  convertedOpportunityId?: string | null;
  dueAt?: string;
  priority?: string;
  completedAt?: string | null;
  occurredAt?: string;
  closedAt?: string | null;
  closeReason?: string | null;
}
export interface CrmDashboard {
  perspective: 'SELF' | 'TEAM' | 'ALL';
  business?: BusinessDashboard;
  customerCount: number;
  newCustomerCount: number;
  leadCount: number;
  followingLeadCount: number;
  opportunityCount: number;
  openAmount: string;
  wonAmount: string;
  wonCount: number;
  taskCount: number;
  overdueTaskCount: number;
  funnel: Array<{ stage: string; count: number; amount: string }>;
  monthlyTrends: Array<{
    month: string;
    customerCount: number | null;
    leadCount: number | null;
    opportunityCount: number | null;
  }>;
  taskStatusDistribution: Array<{ status: string; count: number }> | null;
  leadSourceDistribution: Array<{ source: string; count: number }> | null;
  tasks: CrmRecord[];
  activities: CrmRecord[];
  unavailable: string[];
  generatedAt: string;
}

export interface OpportunityBoard {
  columns: Array<{
    stage: string;
    count: number;
    amountCny: string;
    items: CrmRecord[];
    hasMore: boolean;
  }>;
  cardLimit: number;
  amountCurrency: 'CNY';
  generatedAt: string;
}
export interface LeadSourceStats {
  items: Array<{ source: string; count: number; convertedCount: number; isOther?: boolean }>;
  total: number;
  generatedAt: string;
}

export interface BusinessDashboard {
  projectProgress: Array<{ id: string; name: string; ownerName: string; progress: number | null }>;
  currencies: Array<{
    currency: string;
    opportunityAmount: string;
    wonAmount: string;
    lostAmount: string;
    quoteAmount: string;
    contractAmount: string;
    receivableAmount: string;
    receivedAmount: string;
    outstandingAmount: string;
    overdueAmount: string;
    collectionRate: number | null;
  }>;
  customerStatus: Array<{ label: string; count: number }>;
  customerIndustry: Array<{ label: string; count: number }>;
  contractStatus: Array<{ label: string; count: number }>;
  ticketStatus: Array<{ label: string; count: number }>;
  leadConversionRate: number | null;
  delivery: {
    total: number | null;
    active: number | null;
    completed: number | null;
    overdue: number | null;
  };
  service: {
    total: number | null;
    pending: number | null;
    processing: number | null;
    closed: number | null;
    overdue: number | null;
  };
  trends: Array<{
    kind: string;
    month: string;
    count: number;
    currency: string | null;
    amount: string | null;
  }>;
  departments: Array<{
    id: string | null;
    name: string;
    customerCount: number;
    leadCount: number;
    taskCount: number;
    completedTaskCount: number;
    deliveryCount: number;
    completedDeliveryCount: number;
    currencies: Array<{
      currency: string;
      opportunityAmount: string;
      wonAmount: string;
      receivedAmount: string;
    }>;
  }>;
  recent: Array<{ kind: string; id: string; name: string; at: string }>;
  unavailable: string[];
  scopeNote: string;
}
