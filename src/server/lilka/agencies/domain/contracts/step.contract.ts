import type { CreatedStepRef, StepCreatePayload } from '../dtos/agency.dto';

export abstract class StepContract {
  abstract createStep(data: StepCreatePayload): Promise<CreatedStepRef>;
}
