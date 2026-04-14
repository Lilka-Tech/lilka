import { Injectable } from '@nestjs/common';
import type { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import {
  type StepCreateData,
  StepService,
} from '@/server/lilka/steps/domain/services/step.service';
import { StepContract } from '../../domain/contracts/step.contract';

@Injectable()
export class StepAdapter extends StepContract {
  constructor(private readonly stepService: StepService) {
    super();
  }

  createStep(data: StepCreateData): Promise<StepEntity> {
    return this.stepService.createStep(data);
  }
}
