import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { TextStreamPart, ToolSet } from 'ai';
import { Repository } from 'typeorm';
import { ExecutionService } from '@/server/modules/execution/domain/services/execution.service';
import type { SubagentStreamEvent } from '@/server/modules/messages/outbound/types/subagent.type';
import { StepService } from '@/server/modules/steps/domain/services/step.service';
import type { QualityGateResultEvent, StepContextEvent } from '@/shared/stream-events';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyDeletionService } from './agency-deletion.service';
import { AgencyOutputWriterService } from './agency-output-writer.service';

export interface AgencyCreateData {
  name: string;
  description: string;
  outputPath?: string;
  outputFormat: 'md' | 'txt' | 'json';
  parentAgencyId?: string;
  triggerFolder?: string;
  enableDirectChat: boolean;
}

export interface AgencyUpdateData {
  id: string;
  name?: string;
  description?: string;
  outputPath?: string;
  outputFormat?: 'md' | 'txt' | 'json';
  parentAgencyId?: string | null;
  triggerFolder?: string | null;
  enableDirectChat?: boolean;
}

export interface AgencyExecutionRequest {
  agencyId: string;
  input: string;
}

@Injectable()
export class AgencyService {
  constructor(
    @InjectRepository(AgencyEntity)
    private readonly repository: Repository<AgencyEntity>,
    private readonly stepService: StepService,
    private readonly executionService: ExecutionService,
    private readonly outputWriter: AgencyOutputWriterService,
    private readonly deletionService: AgencyDeletionService,
  ) {}

  async *executeAgency(
    data: AgencyExecutionRequest,
    options?: { taskId?: string },
  ): AsyncGenerator<
    TextStreamPart<ToolSet> | SubagentStreamEvent | StepContextEvent | QualityGateResultEvent,
    string,
    unknown
  > {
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

    await this.outputWriter.writeOutputFile(agency, finalOutput);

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

  async createAgency(data: AgencyCreateData): Promise<AgencyEntity> {
    const agency = this.repository.create(data);
    const saved = await this.repository.save(agency);

    await this.stepService.createStep({
      agencyId: saved.id,
      name: 'Entrypoint',
      description:
        'Ponto de entrada da agência. Configure o agente que processará o input inicial.',
      order: 0,
    });

    await this.stepService.createStep({
      agencyId: saved.id,
      name: 'Output',
      description: 'Saída final da agência.',
      order: 1,
    });

    return (await this.queryAgencyById(saved.id)) as AgencyEntity;
  }

  async updateAgency(data: AgencyUpdateData): Promise<AgencyEntity | null> {
    const updateData: Partial<AgencyEntity> = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.description !== undefined) updateData.description = data.description;
    if (data.outputPath !== undefined) updateData.outputPath = data.outputPath;
    if (data.parentAgencyId !== undefined)
      updateData.parentAgencyId = data.parentAgencyId || undefined;
    if (data.triggerFolder !== undefined)
      updateData.triggerFolder = data.triggerFolder || undefined;
    if (data.enableDirectChat !== undefined) updateData.enableDirectChat = data.enableDirectChat;
    if (data.outputFormat !== undefined) updateData.outputFormat = data.outputFormat;

    await this.repository.update(data.id, updateData);
    return this.queryAgencyById(data.id);
  }

  async deleteAgency(id: string): Promise<void> {
    await this.deletionService.deleteAgency(id);
  }
}
