import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { StepContract } from '../../domain/contracts/step.contract';
import type { CreatedStepRef, StepCreatePayload } from '../../domain/types/step-payload.type';

@Injectable()
export class StepAdapter implements StepContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly createStepUseCase: CreateStepUseCase,
  ) {}

  async createStep(data: StepCreatePayload): Promise<CreatedStepRef> {
    this.logger.info(`agencyId=${data.agencyId}`);
    try {
      const result = await this.createStepUseCase.execute(data);
      this.logger.info(`completed`);
      return { id: result.id };
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      throw error;
    }
  }
}
