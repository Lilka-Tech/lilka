import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import type { StepCreateData } from '@/server/lilka/steps/domain/repositories/step.repository';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { StepContract } from '../../domain/contracts/step.contract';

@Injectable()
export class StepAdapter extends StepContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly createStepUseCase: CreateStepUseCase,
  ) {
    super();
  }

  async createStep(data: StepCreateData): Promise<StepEntity> {
    this.logger.info(`agencyId=${data.agencyId}`);
    try {
      const result = await this.createStepUseCase.execute(data);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      throw error;
    }
  }
}
