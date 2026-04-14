import type { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import type { StepCreateData } from '@/server/lilka/steps/domain/repositories/step.repository';

export abstract class StepContract {
  abstract createStep(data: StepCreateData): Promise<StepEntity>;
}
