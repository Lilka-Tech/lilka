import { Injectable } from '@nestjs/common';
import type { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import type { StepCreateData } from '@/server/lilka/steps/domain/repositories/step.repository';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { StepContract } from '../../domain/contracts/step.contract';

@Injectable()
export class StepAdapter extends StepContract {
  constructor(private readonly createStepUseCase: CreateStepUseCase) {
    super();
  }

  createStep(data: StepCreateData): Promise<StepEntity> {
    return this.createStepUseCase.execute(data);
  }
}
