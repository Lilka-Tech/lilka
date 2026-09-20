import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

import type { StepEntity } from '../entities/step.entity';
import { StepRepository, StepUpdateData } from '../repositories/step.repository';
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
    @Optional() @InjectDataSource() private readonly database?: DataSource,
  ) {}

  async execute(data: StepUpdateData): Promise<StepEntity | null> {
    return this.database ? serializeDataSourceWrite(this.database, () => this.executeCoordinated(data)) : this.executeCoordinated(data);
  }

  private async executeCoordinated(data: StepUpdateData): Promise<StepEntity | null> {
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
