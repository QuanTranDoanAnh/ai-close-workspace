/** The accruals agent (scene 2; decision 1): reads receipts without invoice, builds and requests one accrual each. */
import type { AgentDefinition, TextRef, ToolDefinition, ToolResult } from '../../ports/agent.port';
import { buildAccrualEntryTool } from './build-accrual-entry.tool';
import { listUninvoicedReceiptsTool } from './list-uninvoiced-receipts.tool';
import { requestPostingTool } from './request-posting.tool';

/** Posted and held counts from the tool results, never from model text (R13). */
function stepResult(results: ToolResult<unknown>[]): TextRef {
  const posted = results.filter((result) => result.posting === 'POSTED').length;
  const held = results.filter((result) => result.posting === 'HELD').length;
  return { key: 'activity.accrualsDone', args: [String(posted), String(held)] };
}

export const accrualsAgent: AgentDefinition = {
  code: 'ACCRUALS',
  task:
    'You are the accruals agent of a month-end close. Read the goods receipts without invoice with listUninvoicedReceipts. ' +
    'Build one accrual entry per receipt with buildAccrualEntry, naming the receipt by its material document. ' +
    'Then request the posting of every built entry with requestPosting, again by material document. Then give the final answer. ' +
    'Never state amounts, accounts, document numbers or dates yourself.',
  tools: [listUninvoicedReceiptsTool, buildAccrualEntryTool, requestPostingTool] as ToolDefinition[],
  stepResult,
};
