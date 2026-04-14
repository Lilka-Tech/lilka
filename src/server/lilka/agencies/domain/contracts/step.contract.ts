import type { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import type { StepCreateData } from '@/server/lilka/steps/domain/services/step.service';

export abstract class StepContract {
  abstract createStep(data: StepCreateData): Promise<StepEntity>;
}
