namespace sim;

using { cuid, managed } from '@sap/cds/common';
using { closeworkspace.OpenItemAccountType } from './types';

entity ClosingTasks : cuid, managed {
  companyCode  : String(4);
  fiscalPeriod : String(7);
  seqNo        : Integer;
  title        : String(120);
  owner        : String(60);
  ownerTeam    : String(60);
  isOpen       : Boolean default true;
  predecessor  : Association to ClosingTasks;
}

entity Receipts : cuid, managed {
  companyCode      : String(4);
  fiscalPeriod     : String(7);
  purchaseOrder    : String(10);
  materialDocument : String(10);
  postingDate      : Date;
  supplier         : String(10);
  supplierName     : String(80);
  description      : String(120);
  glAccount        : String(10);
  offsetAccount    : String(10);
  amount           : Decimal(15, 2);
  currency         : String(3);
}

entity AccrualHistoryEntries : cuid, managed {
  companyCode  : String(4);
  fiscalPeriod : String(7);
  supplier     : String(10);
  amount       : Decimal(15, 2);
  currency     : String(3);
}

entity OpenItems : cuid, managed {
  companyCode            : String(4);
  fiscalPeriod           : String(7);
  documentNumber         : String(10);
  postingDate            : Date;
  dueDate                : Date;
  accountType            : OpenItemAccountType;
  businessPartner        : String(10);
  businessPartnerName    : String(80);
  partnerCompanyCode     : String(4);
  reference              : String(40);
  glAccount              : String(10);
  amount                 : Decimal(15, 2);
  currency               : String(3);
  isCleared              : Boolean default false;
  clearingDocument       : String(10);
  clearingIdempotencyKey : String(80);
}

entity BankLines : cuid, managed {
  companyCode     : String(4);
  houseBank       : String(5);
  valueDate       : Date;
  businessPartner : String(10);
  payerName       : String(80);
  reference       : String(40);
  amount          : Decimal(15, 2);
  currency        : String(3);
}

entity JournalEntries : cuid, managed {
  companyCode    : String(4);
  fiscalPeriod   : String(7);
  documentNumber : String(10);
  postingDate    : Date;
  glAccount      : String(10);
  debit          : Decimal(15, 2);
  credit         : Decimal(15, 2);
  currency       : String(3);
  reference      : String(40);
  postedBy       : String(40);
  idempotencyKey : String(80);
}
