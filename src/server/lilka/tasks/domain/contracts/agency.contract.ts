import type { SharedAgency } from '@/server/shared/types/agency.type';

export abstract class AgencyContract {
  abstract queryAgencyById(id: string): Promise<SharedAgency | null>;
}
