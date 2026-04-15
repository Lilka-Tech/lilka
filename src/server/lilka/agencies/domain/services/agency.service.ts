import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { StepContract } from '../contracts/step.contract';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';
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
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
    private readonly stepService: StepContract,
    private readonly outputWriter: AgencyOutputWriterService,
    private readonly eventPublisher: EventPublisherContract,
  ) {
    this.logger.setContext(AgencyService.name);
  }

  async writeOutput(agencyId: string, output: string): Promise<void> {
    this.logger.info(`Writing output for agency: ${agencyId}`);
    const agency = await this.queryAgencyById(agencyId);
    if (!agency) throw new NotFoundException(`Agency ${agencyId} not found`);
    await this.outputWriter.writeOutputFile(agency, output);
  }

  async queryAgencies(): Promise<AgencyEntity[]> {
    this.logger.info('Fetching all agencies');
    return this.agencyRepository.findAll();
  }

  async queryAgencyById(id: string): Promise<AgencyEntity | null> {
    this.logger.info(`Fetching agency by id: ${id}`);
    return this.agencyRepository.findById(id);
  }

  async createAgency(data: AgencyCreateData): Promise<AgencyEntity> {
    const saved = await this.agencyRepository.create(data as Partial<AgencyEntity>);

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

    const result = await this.queryAgencyById(saved.id);
    if (!result) throw new NotFoundException(`Agency ${saved.id} not found`);
    this.eventPublisher.publish('agency.created', result);
    return result;
  }

  async updateAgency(data: AgencyUpdateData): Promise<AgencyEntity | null> {
    const updateData = Object.fromEntries(
      Object.entries(data).filter(([k, v]) => v !== undefined && k !== 'id'),
    ) as Partial<AgencyEntity>;

    await this.agencyRepository.update(data.id, updateData);
    const result = await this.queryAgencyById(data.id);
    if (result) this.eventPublisher.publish('agency.updated', result);
    return result;
  }

  async deleteAgency(id: string): Promise<void> {
    await this.agencyRepository.delete(id);
    this.eventPublisher.publish('agency.deleted', id);
  }
}
