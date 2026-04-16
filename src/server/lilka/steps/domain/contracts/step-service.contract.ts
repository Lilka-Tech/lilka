import { StepEntity } from '../entities/step.entity';

export abstract class StepServiceContract {
  abstract findByAgency(agencyId: string): Promise<StepEntity[]>;
}
