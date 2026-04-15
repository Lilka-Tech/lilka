import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { StepContract } from '../contracts/step.contract';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';
import { QueryAgencyByIdUseCase } from './query-agency-by-id.use-case';

export interface AgencyCreateData {
  name: string;
  description: string;
  outputPath?: string;
  outputFormat: 'md' | 'txt' | 'json';
  parentAgencyId?: string;
  triggerFolder?: string;
  enableDirectChat: boolean;
}

@Injectable()
export class CreateAgencyUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
    private readonly stepService: StepContract,
    private readonly eventPublisher: EventPublisherContract,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
  ) {
    this.logger.setContext(CreateAgencyUseCase.name);
  }

  async execute(data: AgencyCreateData): Promise<AgencyEntity> {
    this.logger.info(`Creating agency: ${data.name}`);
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

    const result = await this.queryAgencyByIdUseCase.execute(saved.id);
    if (!result) throw new NotFoundException(`Agency ${saved.id} not found`);
    this.eventPublisher.publish('agency.created', result);
    this.logger.info(`Agency ${result.id} created successfully`);
    return result;
  }
}
