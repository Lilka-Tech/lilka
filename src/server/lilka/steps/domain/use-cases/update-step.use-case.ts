import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import type { StepEntity } from '../entities/step.entity';
import { StepRepository, type StepUpdateData } from '../repositories/step.repository';
import { ParallelStepTopologyService } from '../services/parallel-step-topology.service';
import { StepReferenceValidator } from '../validators/step-reference.validator';

@Injectable()
export class UpdateStepUseCase {
  constructor(
    @InjectPinoLogger(UpdateStepUseCase.name)
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
    private readonly stepReferenceValidator: StepReferenceValidator,
    private readonly parallelStepTopologyService: ParallelStepTopologyService,
  ) {}

  async execute(data: StepUpdateData): Promise<StepEntity | null> {
    this.logger.debug(`input=${JSON.stringify({ id: data.id })}`);
    try {
      const validatedData = await this.stepReferenceValidator.validateUpdate(data);
      const { parallelAgentIds, parallelTasks, ...stepData } = validatedData;
      const result = await this.stepRepository.update(stepData);
      if (result && parallelTasks !== undefined) await this.parallelStepTopologyService.replaceParallelTasks(result.id, parallelTasks);
      else if (result && parallelAgentIds !== undefined) await this.parallelStepTopologyService.replaceParallelAgents(result.id, parallelAgentIds);
      if (result && parallelTasks === undefined && parallelAgentIds === undefined && (stepData.agentId !== undefined || stepData.subAgencyId !== undefined)) {
        await this.parallelStepTopologyService.clearParallelAgents(result.id);
      }
      this.logger.debug(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
