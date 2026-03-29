import { Injectable } from '@nestjs/common';
import type { TextStreamPart, ToolSet } from 'ai';
import type { SubagentStreamEvent } from '@/server/modules/messages/outbound/types/subagent.type';
import type { StepContextEvent } from '@/shared/stream-events';
import type { DeleteResult } from 'typeorm';
import { StepEntity } from '../entities/step.entity';
import { StepRepository } from '../repositories/step.repository';
import { StepExecutionService } from './step-execution.service';

export interface StepCreateData {
  agencyId: string;
  agentId?: string;
  subAgencyId?: string;
  name: string;
  description?: string;
  order?: number;
  parentId?: string;
  numberOfReexecutions?: number;
  isQualityGate?: boolean;
  returnToStepId?: string;
  maxRetries?: number;
}

export interface StepUpdateData {
  id: string;
  name?: string;
  description?: string;
  order?: number;
  agentId?: string;
  subAgencyId?: string | null;
  numberOfReexecutions?: number;
  isQualityGate?: boolean;
  returnToStepId?: string | null;
  maxRetries?: number;
}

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

  async createStep(data: StepCreateData): Promise<StepEntity> {
    return this.stepRepository.create(data);
  }

  async updateStep(data: StepUpdateData): Promise<StepEntity | null> {
    return this.stepRepository.update(data);
  }

  async deleteStep(id: string): Promise<DeleteResult> {
    return this.stepRepository.delete(id);
  }

  async *executeStepSequence(
    agencyId: string,
    initialInput: string,
    options?: { taskId?: string },
  ): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent | StepContextEvent, string, unknown> {
    return yield* this.stepExecutionService.executeStepSequence(agencyId, initialInput, options);
  }
}
