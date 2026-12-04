import type { BankPort } from '../ports/bank.port';
import type { ClosingTaskPort } from '../ports/closing-task.port';
import type { LedgerPort } from '../ports/ledger.port';
import { BankAdapter } from './bank/bank.adapter';
import { SimClosingTaskAdapter } from './sim/closing-task.adapter';
import { SimLedgerAdapter } from './sim/ledger.adapter';

/** Values of closeworkspace.RunMode. */
export type PortMode = 'SIMULATED' | 'LIVE';

/** The data ports an agent works with, independent of the mode (AD-05). */
export interface Ports {
  closingTasks: ClosingTaskPort;
  ledger: LedgerPort;
  bank: BankPort;
}

/** Supplies the ports for a mode. LIVE fails until live adapters exist (F-09; F-03 open question 3). */
export function bindPorts(mode: PortMode): Ports {
  if (mode === 'SIMULATED') {
    return { closingTasks: new SimClosingTaskAdapter(), ledger: new SimLedgerAdapter(), bank: new BankAdapter() };
  }
  throw new Error('Live mode is not available: no live adapters are installed. Run the demo in simulated mode.');
}
