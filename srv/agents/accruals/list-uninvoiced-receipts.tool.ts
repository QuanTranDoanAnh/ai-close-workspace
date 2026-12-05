/** Tool listUninvoicedReceipts: reads the goods receipts without invoice of the run's company code and period (scene 2). */
import { z } from 'zod';
import type { ToolContext, ToolDefinition, ToolResult } from '../../ports/agent.port';
import type { Receipt } from '../../ports/ledger.port';

const input = z.strictObject({});

const output = z.strictObject({ receipts: z.number().int().nonnegative() });

/** The memory key of a receipt read in this step; later tool calls may refer to it only by material document (R4). */
export function receiptKey(materialDocument: string): string {
  return `receipt:${materialDocument}`;
}

async function execute(_input: z.infer<typeof input>, context: ToolContext): Promise<ToolResult<z.infer<typeof output>>> {
  const receipts: Receipt[] = await context.ledger.listUninvoicedReceipts(context.run.companyCode, context.run.fiscalPeriod);
  for (const receipt of receipts) {
    context.memory.set(receiptKey(receipt.materialDocument), receipt);
  }
  return {
    output: { receipts: receipts.length },
    // References and texts only: no amounts, accounts, dates or IDs go to the model (R4, R8).
    modelView: receipts.map((receipt) => ({
      purchaseOrder: receipt.purchaseOrder,
      materialDocument: receipt.materialDocument,
      supplierName: receipt.supplierName,
      description: receipt.description,
    })),
  };
}

export const listUninvoicedReceiptsTool: ToolDefinition<z.infer<typeof input>, z.infer<typeof output>> = {
  name: 'listUninvoicedReceipts',
  description:
    'Reads the goods receipts of the close run that have no invoice yet, with purchase order, material document, supplier and description.',
  input,
  output,
  permission: { action: 'READ_RECEIPTS', companyCodes: (_input, context) => [context.run.companyCode] },
  execute,
};
