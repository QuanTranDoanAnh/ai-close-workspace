/**
 * Tool requestPosting: requests the posting of an entry built earlier in the step (F-04 posting request; R1, R4, R9).
 * The input is the material document only: an amount, account or date is an unknown key and fails validation (AC-21).
 */
import { z } from 'zod';
import type { AccrualEntry } from '../../policy/accrual-entry';
import { formatAmount, toCents } from '../../policy/amounts';
import type { ToolContext, ToolDefinition, ToolResult } from '../../ports/agent.port';
import type { PostingRequest } from '../../ports/posting.port';
import { ToolError } from '../tool-error.tool';
import { entryKey, knownReceipt } from './build-accrual-entry.tool';

const input = z.strictObject({ materialDocument: z.string().min(1) });

const output = z.strictObject({
  purchaseOrder: z.string(),
  result: z.enum(['POSTED', 'HELD']),
  documentNumber: z.string().optional(),
  isRepeat: z.boolean(),
});

type Input = z.infer<typeof input>;
type Output = z.infer<typeof output>;

/** The rule a hold reason names (R5). */
const RULE_BY_REASON: Record<string, string> = { OVER_LIMIT: 'R1', SECOND_COMPANY_CODE: 'R2', NO_UNIQUE_MATCH: 'R10' };

function builtEntry(materialDocument: string, context: ToolContext): AccrualEntry {
  knownReceipt(materialDocument, context);
  const entry = context.memory.get(entryKey(materialDocument));
  if (entry === undefined) {
    throw new ToolError({ key: 'tool.unknownReference', args: [materialDocument] });
  }
  return entry as AccrualEntry;
}

/** The posting request, built in code from the stored entry (R4). */
function postingRequest(entry: AccrualEntry, supplierName: string, context: ToolContext): PostingRequest {
  return {
    runId: context.run.id,
    agentCode: 'ACCRUALS',
    companyCode: entry.companyCode,
    postingDate: entry.postingDate,
    reference: entry.reference,
    currency: entry.currency,
    supplier: entry.supplier,
    title: context.render({ key: 'accrual.title', args: [entry.purchaseOrder] }),
    summary: context.render({ key: 'accrual.summary', args: [entry.description, supplierName, entry.purchaseOrder] }),
    sources: [
      { description: context.render({ key: 'source.purchaseOrder', args: [entry.purchaseOrder] }), reference: entry.purchaseOrder },
      {
        description: context.render({ key: 'source.materialDocument', args: [entry.materialDocument] }),
        reference: entry.materialDocument,
      },
    ],
    lines: entry.lines,
  };
}

function amountOf(entry: AccrualEntry): string {
  return formatAmount(toCents(entry.lines[0]?.debit ?? '0.00'));
}

async function execute(request: Input, context: ToolContext): Promise<ToolResult<Output>> {
  const entry = builtEntry(request.materialDocument, context);
  const receipt = knownReceipt(request.materialDocument, context);
  const outcome = await context.posting.requestPosting(postingRequest(entry, receipt.supplierName, context), context.now());
  const purchaseOrder = entry.purchaseOrder;
  if (outcome.kind === 'DENIED') {
    throw new ToolError(outcome.text, { isDenial: true });
  }
  if (outcome.kind === 'HELD') {
    const rule = RULE_BY_REASON[outcome.reasonCode] ?? outcome.reasonCode;
    return {
      output: { purchaseOrder, result: 'HELD', isRepeat: outcome.isRepeat },
      // Never the proposal ID (R8).
      modelView: { purchaseOrder, result: 'HELD' },
      sourceReference: purchaseOrder,
      activity: outcome.isRepeat ? undefined : { key: 'activity.held', args: [purchaseOrder, amountOf(entry), rule] },
      posting: 'HELD',
    };
  }
  const { documentNumber } = outcome;
  return {
    output: { purchaseOrder, result: 'POSTED', documentNumber, isRepeat: outcome.isRepeat },
    modelView: { purchaseOrder, result: 'POSTED', documentNumber },
    sourceReference: purchaseOrder,
    activity: outcome.isRepeat ? undefined : { key: 'activity.posted', args: [documentNumber, purchaseOrder, amountOf(entry)] },
    posting: 'POSTED',
  };
}

export const requestPostingTool: ToolDefinition<Input, Output> = {
  name: 'requestPosting',
  description:
    'Requests the posting of an accrual entry built with buildAccrualEntry, named by its material document. The policy posts it or holds it for a decision.',
  input,
  output,
  permission: 'IN_REQUEST',
  execute,
};
