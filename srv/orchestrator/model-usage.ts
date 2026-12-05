/** Model usage counts per run and consumer (architecture 5.4; F-05 decision 6). */
import cds from '@sap/cds';
import type { ModelConsumer } from '../ports/model.port';
import { inTransaction } from './records';

const ENTITY = 'closeworkspace.ModelUsageStats';

/** Counts one answered model call with its tokens; one row per run and consumer. Runs in its own transaction. */
export async function countModelCall(runId: string, consumer: ModelConsumer, tokens: { input: number; output: number }): Promise<void> {
  await inTransaction(async () => {
    const row = (await cds.run(cds.ql.SELECT.one.from(ENTITY).where({ run_ID: runId, consumer }))) as Record<string, unknown> | undefined;
    if (!row) {
      await cds.run(
        cds.ql.INSERT.into(ENTITY).entries({
          ID: cds.utils.uuid(),
          run_ID: runId,
          consumer,
          calls: 1,
          inputTokens: tokens.input,
          outputTokens: tokens.output,
        }),
      );
      return;
    }
    await cds.run(
      cds.ql.UPDATE.entity(ENTITY)
        .set({
          calls: Number(row.calls ?? 0) + 1,
          inputTokens: Number(row.inputTokens ?? 0) + tokens.input,
          outputTokens: Number(row.outputTokens ?? 0) + tokens.output,
        })
        .where({ ID: row.ID }),
    );
  });
}
