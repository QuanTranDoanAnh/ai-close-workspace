import type { Amount } from './ledger.port';
export interface BankLine {
  id: string;
  companyCode: string;
  houseBank: string;
  valueDate: string; // 'YYYY-MM-DD'
  businessPartner: string;
  payerName: string;
  reference: string;
  amount: Amount;
  currency: string;
  createdAt: string; // ISO timestamp
}
export interface BankPort {
  /** Statement lines of the company code; with `since`, only those with createdAt > since. */
  listBankLines(companyCode: string, since?: string): Promise<BankLine[]>;
}
