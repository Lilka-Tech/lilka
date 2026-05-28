import type { AgencyVersionRecord } from '../types/task.types';

export abstract class AgencyVersionQueryContract {
  abstract queryByAgency(agencyId: string): Promise<AgencyVersionRecord[]>;
}
