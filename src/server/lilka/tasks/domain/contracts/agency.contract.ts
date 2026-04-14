import type { Result } from '@/server/shared/common/result.helper';

export abstract class AgencyContract {
  abstract queryAgencyById(id: string): Promise<Result<any>>;
}
