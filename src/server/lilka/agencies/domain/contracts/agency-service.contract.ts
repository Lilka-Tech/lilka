import type { Result } from '@/server/shared/helpers/result.helper';
import type { AgencyEntity } from '../entities/agency.entity';

export abstract class AgencyServiceContract {
  abstract findAll(): Promise<Result<AgencyEntity[]>>;
  abstract findById(id: string): Promise<Result<AgencyEntity>>;
  abstract create(data: any): Promise<Result<AgencyEntity>>;
  abstract update(id: string, data: any): Promise<Result<AgencyEntity>>;
  abstract delete(id: string): Promise<Result<void>>;
  abstract writeOutput(agencyId: string, output: string): Promise<Result<void>>;
}
