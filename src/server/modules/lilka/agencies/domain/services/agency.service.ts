import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { StepService } from '@/server/modules/lilka/steps/domain/services/step.service';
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

@Injectable()
export class AgencyService {
  constructor(
    @InjectRepository(AgencyEntity)
    private readonly repository: Repository<AgencyEntity>,
    private readonly stepService: StepService,
    private readonly outputWriter: AgencyOutputWriterService,
    private readonly deletionService: AgencyDeletionService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async writeOutput(agencyId: string, output: string): Promise<void> {
    const agency = await this.queryAgencyById(agencyId);
    if (!agency) throw new Error(`Agency ${agencyId} not found`);
    await this.outputWriter.writeOutputFile(agency, output);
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

    const result = (await this.queryAgencyById(saved.id)) as AgencyEntity;
    this.eventEmitter.emit('agency.created', result);
    return result;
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
    const result = await this.queryAgencyById(data.id);
    if (result) this.eventEmitter.emit('agency.updated', result);
    return result;
  }

  async deleteAgency(id: string): Promise<void> {
    await this.deletionService.deleteAgency(id);
    this.eventEmitter.emit('agency.deleted', id);
  }
}
