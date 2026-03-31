import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { TextStreamPart, ToolSet } from 'ai';
import { DeleteResult, Repository } from 'typeorm';
import { ExecutionService } from '@/server/modules/execution/domain/services/execution.service';
import type { SubagentStreamEvent } from '@/server/modules/messages/outbound/types/subagent.type';
import { StepService } from '@/server/modules/steps/domain/services/step.service';
import {
  CreateAgencyInput,
  ExecuteAgencyInput,
  UpdateAgencyInput,
} from '../../inbound/dtos/agency.dtos';
import { AgencyEntity } from '../entities/agency.entity';

@Injectable()
export class AgencyService {
  constructor(
    @InjectRepository(AgencyEntity)
    private readonly repository: Repository<AgencyEntity>,
    private readonly stepService: StepService,
    private readonly executionService: ExecutionService,
  ) {}

  async *executeAgency(
    data: ExecuteAgencyInput,
    options?: { taskId?: string },
  ): AsyncGenerator<TextStreamPart<ToolSet> | SubagentStreamEvent, string, unknown> {
    const agency = await this.queryAgencyById(data.agencyId);
    if (!agency) throw new Error(`Agency ${data.agencyId} not found`);

    const stream = this.stepService.executeStepSequence(data.agencyId, data.input, options);
    const finalOutput = yield* stream;

    await this.executionService.createExecution({
      type: 'agency',
      agencyId: data.agencyId,
      input: data.input,
      output: finalOutput,
    });

    return finalOutput;
  }

  async queryAgencies(): Promise<AgencyEntity[]> {
    return this.repository.find({ relations: ['steps', 'parentAgency'] });
  }

  async queryAgencyById(id: string): Promise<AgencyEntity | null> {
    return this.repository.findOne({
      where: { id },
      relations: ['steps', 'steps.agent', 'steps.subAgency', 'parentAgency', 'childAgencies'],
    });
  }

  async createAgency(data: CreateAgencyInput): Promise<AgencyEntity> {
    const agency = this.repository.create(data);
    const saved = await this.repository.save(agency);

    await this.stepService.createStep({
      agencyId: saved.id,
      name: 'Entrypoint',
      description:
        'Ponto de entrada da agência. Configure o agente que processará o input inicial.',
      order: 0,
    });

    return (await this.queryAgencyById(saved.id)) as AgencyEntity;
  }

  async updateAgency(data: UpdateAgencyInput): Promise<AgencyEntity | null> {
    const updateData: Partial<AgencyEntity> = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.description !== undefined) updateData.description = data.description;
    if (data.outputPath !== undefined) updateData.outputPath = data.outputPath;
    if (data.parentAgencyId !== undefined)
      updateData.parentAgencyId = data.parentAgencyId || undefined;
    if (data.triggerFolder !== undefined)
      updateData.triggerFolder = data.triggerFolder || undefined;
    if (data.enableDirectChat !== undefined) updateData.enableDirectChat = data.enableDirectChat;

    await this.repository.update(data.id, updateData);
    return this.queryAgencyById(data.id);
  }

  async deleteAgency(id: string): Promise<DeleteResult> {
    return await this.repository.delete(id);
  }
}
