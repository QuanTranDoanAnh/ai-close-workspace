/**
 * Tool buildAccrualEntry: builds the accrual entry of one receipt read earlier in the step (R4; decisions 1 and 7).
 * The model names the receipt by material document; amount, accounts and posting date come from the receipt and the run.
 */
import { z } from 'zod';
import { buildAccrualEntry } from '../../policy/accrual-entry';
import type { ToolContext, ToolDefinition, ToolResult } from '../../ports/agent.port';
import type { Receipt } from '../../ports/ledger.port';
import { ToolError } from '../tool-error.tool';
import { receiptKey } from './list-uninvoiced-receipts.tool';

const input = z.strictObject({ materialDocument: z.string().min(1) });

const output = z.strictObject({ materialDocument: z.string(), purchaseOrder: z.string() });

type Input = z.infer<typeof input>;

/** The memory key of an entry built in this step. */
export function entryKey(materialDocument: string): string {
  return `entry:${materialDocument}`;
}

/** The receipt of an earlier tool result; an unknown reference is refused (R4; AC-22). */
export function knownReceipt(materialDocument: string, context: ToolContext): Receipt {
  const receipt = context.memory.get(receiptKey(materialDocument));
  if (receipt === undefined) {
    throw new ToolError({ key: 'tool.unknownReference', args: [materialDocument] });
  }
  return receipt as Receipt;
}

function execute(request: Input, context: ToolContext): Promise<ToolResult<z.infer<typeof output>>> {
  const receipt = knownReceipt(request.materialDocument, context);
  const entry = buildAccrualEntry(receipt, context.run.fiscalPeriod);
  context.memory.set(entryKey(receipt.materialDocument), entry);
  return Promise.resolve({
    output: { materialDocument: entry.materialDocument, purchaseOrder: entry.purchaseOrder },
    modelView: { materialDocument: entry.materialDocument, built: true },
    sourceReference: entry.purchaseOrder,
  });
}

/** The company code of the receipt, or of the run when the reference is unknown (the call then fails in execute). */
function companyCodes(request: unknown, context: ToolContext): string[] {
  const parsed = input.safeParse(request);
  const receipt = parsed.success ? context.memory.get(receiptKey(parsed.data.materialDocument)) : undefined;
  return [receipt === undefined ? context.run.companyCode : (receipt as Receipt).companyCode];
}

export const buildAccrualEntryTool: ToolDefinition<Input, z.infer<typeof output>> = {
  name: 'buildAccrualEntry',
  description:
    'Builds the accrual entry for one goods receipt without invoice, named by its material document from the result of listUninvoicedReceipts.',
  input,
  output,
  permission: { action: 'READ_RECEIPTS', companyCodes },
  execute,
};
