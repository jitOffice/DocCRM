/**
 * Turn raw backend / class-validator dumps (e.g. "items.0.name must be longer than or equal to
 * 1 characters; items.0.单价须为非负金额，最多两位小数") into plain, business-friendly Chinese.
 * Runs entirely on the frontend display layer: it never changes submitted values, field names,
 * enums, or the API contract — only the wording users see.
 */

// Friendly labels for common backend field identifiers. Unknown identifiers are dropped so raw
// English field names never reach the user.
const FIELD_LABELS: Record<string, string> = {
  name: '名称',
  title: '标题',
  subject: '主题',
  description: '说明',
  remark: '备注',
  reason: '原因',
  note: '备注',
  reference: '引用编号',
  keywords: '关键词',
  keyword: '关键词',
  category: '文档类型',
  content: '内容',
  text: '文本',
  quantity: '数量',
  unitPrice: '单价',
  price: '单价',
  amount: '金额',
  total: '合计',
  discountRate: '折扣',
  taxRate: '税率',
  currency: '币种',
  validUntil: '有效期',
  validFrom: '生效日期',
  dueDate: '截止时间',
  deadline: '截止时间',
  date: '日期',
  expectedVersion: '数据版本',
  version: '版本',
  status: '状态',
  stage: '阶段',
  priority: '优先级',
  type: '类型',
  position: '职位',
  decisionRole: '决策角色',
  phone: '联系电话',
  mobile: '手机号',
  email: '邮箱',
  address: '地址',
  customerId: '客户',
  customerName: '客户名称',
  contactId: '联系人',
  leadId: '线索',
  opportunityId: '关联商机',
  contractId: '合同',
  quoteId: '报价',
  ownerId: '负责人',
  assigneeId: '处理人',
  owner: '负责人',
  assignee: '处理人',
  documentId: '文档',
  attachmentId: '附件',
  fileId: '文件',
  id: '记录',
};

// Path segments that represent a collection; combined with an index they read as "明细第N项".
const CONTAINER_LABELS: Record<string, string> = {
  items: '明细',
  lines: '明细',
  list: '列表',
  children: '子项',
};

// English class-validator default messages -> friendly Chinese.
const REASON_RULES: [RegExp, (match: RegExpMatchArray) => string][] = [
  [/^must be longer than or equal to (\d+) characters?\.?$/i, (m) => (+m[1] <= 1 ? '不能为空' : `至少需要 ${m[1]} 个字符`)],
  [/^must be longer than (\d+) characters?\.?$/i, (m) => (+m[1] <= 1 ? '不能为空' : `至少需要 ${m[1]} 个字符`)],
  [/^must be a long enough string,? length must be greater than (\d+)$/i, (m) => (+m[1] <= 1 ? '不能为空' : `至少需要 ${m[1]} 个字符`)],
  [/^must be shorter than or equal to (\d+) characters?\.?$/i, (m) => `最多 ${m[1]} 个字符`],
  [/^must be shorter than (\d+) characters?\.?$/i, (m) => `最多 ${m[1]} 个字符`],
  [/^must be a valid string,? length must be shorter than or equal to (\d+)$/i, (m) => `最多 ${m[1]} 个字符`],
  [/^should not be empty\.?$/i, () => '不能为空'],
  [/^must not be empty\.?$/i, () => '不能为空'],
  [/^should not be null\.?$/i, () => '不能为空'],
  [/^should be a number\.?$/i, () => '需为数字'],
  [/^must be a number\.?$/i, () => '需为数字'],
  [/^must be an integer(?: number)?\.?$/i, () => '需为整数'],
  [/^must be a (?:positive|negative) (?:integer|number)\.?$/i, () => '数值不符合要求'],
  [/^must be a boolean(?: value)?\.?$/i, () => '请选择是或否'],
  [/^must be a string\.?$/i, () => '格式不正确'],
  [/^must be a valid email address\.?$/i, () => '格式不正确'],
  [/^must be a valid URL\.?$/i, () => '格式不正确'],
  [/^must be a valid (?:date|datetime)(?: string)?\.?$/i, () => '日期无效'],
  [/^must be (?:an? )?uuid\.?$/i, () => '请选择有效的记录'],
  [/^Array must contain at least (\d+) element.*$/i, (m) => `请至少添加 ${m[1]} 项`],
  [/^Array must not contain more than (\d+) element.*$/i, (m) => `最多添加 ${m[1]} 项`],
  [/^must be one of the following values:.*$/i, () => '取值不在可选范围内'],
  [/^must match ".*" regular expression$/i, () => '格式不正确'],
  [/^must be (?:greater|less) (?:than|or equal to) .*/i, () => '超出允许范围'],
];

function translateReason(reason: string): string {
  for (const [pattern, build] of REASON_RULES) {
    const match = reason.match(pattern);
    if (match) return build(match);
  }
  // Any remaining Latin text is still a raw validator string — never show it to users.
  return /[A-Za-z]/.test(reason) ? '填写格式不符合要求，请检查后重试' : reason;
}

function describePath(path: string): { index: string; field: string } {
  let index = '';
  let field = '';
  for (const part of path.split('.')) {
    if (!part) continue;
    if (/^\d+$/.test(part)) {
      index += `第${Number(part) + 1}项`;
      continue;
    }
    if (CONTAINER_LABELS[part]) {
      index += CONTAINER_LABELS[part];
      continue;
    }
    const label = FIELD_LABELS[part];
    if (label) field += label;
    // Unknown identifier: intentionally dropped to avoid leaking backend field names.
  }
  return { index, field };
}

function humanizeSegment(raw: string): string {
  const seg = raw.trim();
  if (!seg) return '';
  if (/should not exist/i.test(seg)) return '包含系统不认识的字段，请刷新页面后重试';

  const match = seg.match(/^([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*)[.\s]*(.*)$/);
  let path = '';
  let reason = seg;
  if (match) {
    path = match[1];
    reason = match[2].trim();
  }
  if (!reason) return seg;

  const { index, field } = describePath(path);
  // Developer-authored friendly Chinese message: keep the wording, add item context only.
  if (/[\u3400-\u9fff]/u.test(reason)) {
    return index ? `${index}：${reason}` : reason;
  }
  const translated = translateReason(reason);
  const head = `${index}${field}`;
  if (!head) return translated;
  // 「请…」 reads as a full instruction; join with a colon so it does not mash into the subject.
  return /^请/u.test(translated) ? `${head}：${translated}` : `${head}${translated}`;
}

function looksLikeValidation(message: string): boolean {
  return (
    /\b(?:must|should|cannot)\b/i.test(message) ||
    /\bshould not exist\b/i.test(message) ||
    /[A-Za-z0-9_]+\.\d+\./.test(message)
  );
}

export function humanizeValidationMessage(message: unknown): string | null {
  if (typeof message !== 'string' || !message || message.length > 800) return null;
  if (!looksLikeValidation(message)) return null;
  const result = message
    .split(';')
    .map(humanizeSegment)
    .map((part) => part.trim())
    .filter(Boolean)
    .join('；');
  return result && result !== message ? result : null;
}
