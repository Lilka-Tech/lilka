import type { AgencyStepView } from '../dtos/agency.dto';

export abstract class StepLookupContract {
  abstract findByAgencyId(agencyId: string, options?: { deep?: boolean }): Promise<AgencyStepView[]>;
  abstract findByAgencyIds(agencyIds: string[]): Promise<Map<string, AgencyStepView[]>>;
}
