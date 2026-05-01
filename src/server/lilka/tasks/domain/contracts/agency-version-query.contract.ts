import type { AgencyVersionRecord } from '../dtos/task.dto';

export abstract class AgencyVersionQueryContract {
  abstract queryByAgency(agencyId: string): Promise<AgencyVersionRecord[]>;
}
