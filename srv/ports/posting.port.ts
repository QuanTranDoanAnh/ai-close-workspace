/**
 * Posting port (F-05): the request and outcome of a posting request, so that agents can request postings
 * without importing the orchestrator (SRV-10). Implemented by srv/orchestrator/posting-requests.ts. Types only.
 */

/** Amounts as strings with '.' and two decimals; '0.00' on the other side (R4). */
export interface PostingRequestLine {
  glAccount: string;
  debit: string;
  credit: string;
  partnerCompanyCode?: string;
}

export interface PostingRequest {
  runId: string;
  agentCode: string;
  companyCode: string;
  postingDate: string;
  reference: string;
  currency: string;
  supplier?: string;
  title: string;
  summary: string;
  sources: { description: string; reference: string }[];
  lines: PostingRequestLine[];
}

export type RequestOutcome =
  | { kind: 'POSTED' | 'CLEARED'; documentNumber: string; isRepeat: boolean }
  | { kind: 'HELD'; proposalId: string; reasonCode: string; isRepeat: boolean }
  | { kind: 'DENIED'; text: string };

export interface PostingPort {
  requestPosting(request: PostingRequest, now: string): Promise<RequestOutcome>;
}
