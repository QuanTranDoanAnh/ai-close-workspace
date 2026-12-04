/** Decimal amount as a string with '.' and two decimals, for example '48200.00'. Passed through unchanged (R4). */
export type Amount = string;
export type OpenItemAccountType = 'CUSTOMER' | 'SUPPLIER'; // values of closeworkspace.OpenItemAccountType

export interface Receipt {
  id: string;
  companyCode: string;
  fiscalPeriod: string; // 'MM/YYYY'
  purchaseOrder: string;
  materialDocument: string;
  postingDate: string; // 'YYYY-MM-DD'
  supplier: string;
  supplierName: string;
  description: string;
  glAccount: string;
  offsetAccount: string;
  amount: Amount;
  currency: string;
  createdAt: string; // ISO timestamp; what `since` compares against (open question 4)
}
export interface AccrualHistoryEntry {
  companyCode: string;
  fiscalPeriod: string;
  supplier: string;
  amount: Amount;
  currency: string;
} // raw monthly amounts, no average (R13)
export interface OpenItem {
  id: string;
  companyCode: string;
  fiscalPeriod: string;
  documentNumber: string;
  postingDate: string;
  dueDate: string;
  accountType: OpenItemAccountType;
  businessPartner: string;
  businessPartnerName: string;
  partnerCompanyCode: string | null;
  reference: string;
  glAccount: string;
  amount: Amount;
  currency: string;
}
export interface OpenItemFilter {
  businessPartner?: string;
  amount?: Amount;
  reference?: string;
} // each given field is an equality condition; all given fields must hold
export interface JournalEntryLine {
  glAccount: string;
  debit: Amount; // '0.00' on a credit line
  credit: Amount; // '0.00' on a debit line
}
export interface JournalEntry {
  companyCode: string;
  fiscalPeriod: string;
  postingDate: string; // 'YYYY-MM-DD'
  reference: string;
  currency: string;
  postedBy: string; // technical user of the agent, for example 'AGENT_ACCR_01' (R9, INT-08)
  idempotencyKey: string; // created and stored by the caller (F-04) before the call (R6)
  lines: JournalEntryLine[];
}
export interface ClearingRequest {
  companyCode: string;
  documentNumber: string; // the open item to clear
  bankReference: string; // the bank line it is cleared against, for example 'TRF-77310'
  clearedBy: string; // technical user, for example 'AGENT_AR_01'; passed through for the live adapter (F-09), not stored in simulated mode
  idempotencyKey: string;
}
export interface LedgerPort {
  /** Receipts of the company code and period; with `since`, only those with createdAt > since. */
  listUninvoicedReceipts(companyCode: string, fiscalPeriod: string, since?: string): Promise<Receipt[]>;
  /** Entries of the `months` calendar months immediately before `beforePeriod`, ascending by period. */
  listAccrualHistory(companyCode: string, supplier: string, beforePeriod: string, months: number): Promise<AccrualHistoryEntry[]>;
  /** Uncleared items of the period in either company code whose partnerCompanyCode is the other one; ordered by companyCode, documentNumber. */
  listIntercompanyItems(companyCode: string, partnerCompanyCode: string, fiscalPeriod: string): Promise<OpenItem[]>;
  /** Uncleared items of the company code and account type, any period, matching the filter; ordered by documentNumber. */
  listOpenItems(companyCode: string, accountType: OpenItemAccountType, filter: OpenItemFilter): Promise<OpenItem[]>;
  /** Posts a balanced entry and returns its document number; a known key returns the stored number and writes nothing. */
  postJournalEntry(entry: JournalEntry): Promise<string>;
  /** Flags the open item cleared and returns the clearing document number; a known key returns the stored number and changes nothing. No journal line. */
  clearOpenItem(request: ClearingRequest): Promise<string>;
}
