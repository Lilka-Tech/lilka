import { Injectable } from '@nestjs/common';
import type { TextStreamPart, ToolSet } from 'ai';
import type { SubagentStreamEvent } from '@/server/modules/messages/outbound/types/subagent.type';
import type { DeleteResult } from 'typeorm';
import type { CreateStepInput, UpdateStepInput } from '../../inbound/dtos/step.dtos';
import { StepEntity } from '../entities/step.entity';
import { StepRepository } from '../repositories/step.repository';
import { StepExecutionService } from './step-execution.service';

@Injectable()
export class StepService {
  constructor(
    private readonly stepRepository: StepRepository,
    private readonly stepExecutionService: StepExecutionService,
  ) {}

  async querySteps(
    options: { limit?: number; offset?: number } = {},
  ): Promise<{ data: StepEntity[]; total: number }> {
    return this.stepRepository.findAll(options);
  }

  async queryStepById(id: string): Promise<StepEntity | null> {
    return this.stepRepository.findById(id);
  }

  async queryStepsByAgency(agencyId: string): Promise<StepEntity[]> {
    return this.stepRepository.findByAgency(agencyId);
  }

  async createStep(data: CreateStepInput): Promise<StepEntity> {
    return this.stepRepository.create(data);
  }

  async updateStep(data: UpdateStepInput): Promise<StepEntity | null> {
    return this.stepRepository.update(data);
  }

  async deleteStep(id: string): Promise<DeleteResult> {
    return this.stepRepository.delete(id);
  }

  async *executeStepSequence(
    agencyId: string,
    initialInput: string,
    options?: { taskId?: string },
  ): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent, string, unknown> {
    return yield* this.stepExecutionService.executeStepSequence(agencyId, initialInput, options);
  }
}
