export interface ClosingTask {
  id: string; // sim.ClosingTasks.ID
  companyCode: string;
  fiscalPeriod: string; // 'MM/YYYY'
  seqNo: number;
  title: string;
  owner: string;
  ownerTeam: string;
  isOpen: boolean;
  predecessorId: string | null; // id of another task of the same list, or null
}
export interface ClosingTaskPort {
  /** All tasks of the company code and period, ordered by seqNo; [] when there are none. */
  listClosingTasks(companyCode: string, fiscalPeriod: string): Promise<ClosingTask[]>;
}
