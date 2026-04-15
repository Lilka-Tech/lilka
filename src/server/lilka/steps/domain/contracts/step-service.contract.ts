import type { Result } from '@/server/shared/helpers/result.helper';
import type { StepEntity } from '../entities/step.entity';

export abstract class StepServiceContract {
  abstract findAll(options?: {
    limit?: number;
    offset?: number;
  }): Promise<Result<{ data: StepEntity[]; total: number }>>;
  abstract findById(id: string): Promise<Result<StepEntity>>;
  abstract findByAgency(agencyId: string): Promise<Result<StepEntity[]>>;
  abstract create(data: any): Promise<Result<StepEntity>>;
  abstract update(data: any): Promise<Result<StepEntity>>;
  abstract delete(id: string): Promise<Result<void>>;
}
