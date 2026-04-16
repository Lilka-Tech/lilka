import type { Result } from '@/server/shared/types/result-helper.type';
import { AgencyEntity } from '../entities/agency.entity';

export abstract class AgencyServiceContract {
  abstract findById(id: string): Promise<Result<AgencyEntity>>;
  abstract writeOutput(agencyId: string, output: string): Promise<void>;
}
