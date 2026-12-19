import type { CrmRecord } from './crm';
export type FinanceResource = 'quote' | 'contract' | 'payment';
export interface QuoteLine {
  name: string;
  quantity: string;
  unitPrice: string;
  discountRate?: string;
  taxRate?: string;
  netAmount?: string;
  taxAmount?: string;
  totalAmount?: string;
}
export interface FinanceRecord extends CrmRecord {
  approvalStatus?: string;
  approvalInstanceId?: string | null;
  approvalReason?: string | null;
  version: number;
  quoteCode?: string;
  contractCode?: string;
  receiptCode?: string;
  customerId?: string;
  contractId?: string;
  quoteId?: string | null;
  quoteRevisionId?: string | null;
  contractRevisionId?: string;
  items?: QuoteLine[];
  validUntil?: string | null;
  netAmount?: string;
  taxAmount?: string;
  totalAmount?: string;
  signDate?: string | null;
  effectiveDate?: string | null;
  expiryDate?: string | null;
  archiveReference?: string | null;
  dueDate?: string;
  receivedAmount?: string;
  remainingAmount?: string;
  displayStatus?: string;
  planId?: string;
  receivedAt?: string;
  reference?: string;
  reversedAt?: string | null;
  reverseReason?: string | null;
}
export interface ContentRevision {
  id: string;
  version: number;
  createdAt: string;
  actorId: string;
  snapshot: FinanceRecord;
}
