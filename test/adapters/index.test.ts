import { bindPorts } from '../../srv/adapters/index';
import type { Ports } from '../../srv/adapters/index';
import { SimClosingTaskAdapter } from '../../srv/adapters/sim/closing-task.adapter';
import { SimLedgerAdapter } from '../../srv/adapters/sim/ledger.adapter';
import { BankAdapter } from '../../srv/adapters/bank/bank.adapter';

describe('port binding (srv/adapters/index)', () => {
  it('binds the simulated closing task adapter in mode SIMULATED (F-03 AC-5)', () => {
    expect(bindPorts('SIMULATED').closingTasks).toBeInstanceOf(SimClosingTaskAdapter);
  });

  it('binds the simulated ledger adapter in mode SIMULATED (F-03 AC-5)', () => {
    expect(bindPorts('SIMULATED').ledger).toBeInstanceOf(SimLedgerAdapter);
  });

  it('binds the bank adapter in mode SIMULATED (F-03 AC-5)', () => {
    expect(bindPorts('SIMULATED').bank).toBeInstanceOf(BankAdapter);
  });

  it('exposes every port operation to a caller that names no adapter (F-03 AC-5, AD-05)', () => {
    const ports: Ports = bindPorts('SIMULATED');
    const exposed = {
      closingTasks: typeof ports.closingTasks.listClosingTasks,
      listUninvoicedReceipts: typeof ports.ledger.listUninvoicedReceipts,
      listAccrualHistory: typeof ports.ledger.listAccrualHistory,
      listIntercompanyItems: typeof ports.ledger.listIntercompanyItems,
      listOpenItems: typeof ports.ledger.listOpenItems,
      postJournalEntry: typeof ports.ledger.postJournalEntry,
      clearOpenItem: typeof ports.ledger.clearOpenItem,
      listBankLines: typeof ports.bank.listBankLines,
    };
    expect(Object.values(exposed).every((kind) => kind === 'function')).toBe(true);
  });

  it('fails in mode LIVE with a plain-language error that live mode is not available (F-03 AC-6)', () => {
    expect(() => bindPorts('LIVE')).toThrow(/Live mode is not available/);
  });

  it('returns no port object under the label LIVE (F-03 AC-6)', () => {
    let ports: Ports | undefined;
    try {
      ports = bindPorts('LIVE');
    } catch {
      // expected: the binding fails
    }
    expect(ports).toBeUndefined();
  });
});
