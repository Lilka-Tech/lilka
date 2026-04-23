export interface AgencyStepView {
  id: string;
  agencyId: string;
  name: string;
  description?: string;
  order: number;
  agent: { id: string; name: string } | null;
  subAgency: { id: string; name: string } | null;
}

export abstract class StepLookupContract {
  abstract findByAgencyId(agencyId: string, options?: { deep?: boolean }): Promise<AgencyStepView[]>;
  abstract findByAgencyIds(agencyIds: string[]): Promise<Map<string, AgencyStepView[]>>;
}
