import type { CreatedStepRef, StepCreatePayload } from '../types/step-payload.type';

export abstract class StepContract {
  abstract createStep(data: StepCreatePayload): Promise<CreatedStepRef>;
}
