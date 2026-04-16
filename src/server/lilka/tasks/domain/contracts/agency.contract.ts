import type { SharedAgency } from '@/server/shared/domain/types/agency.type';
import type { Result } from '@/server/shared/types/result-helper.type';

export abstract class AgencyContract {
  abstract queryAgencyById(id: string): Promise<Result<SharedAgency>>;
}
