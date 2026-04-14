import { Injectable, Logger } from '@nestjs/common';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { StepContract } from '../contracts/step.contract';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyNotFoundError } from '../errors/agency-not-found.error';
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
  private readonly logger = new Logger(CreateAgencyUseCase.name);

  constructor(
    private readonly agencyRepository: AgencyRepository,
    private readonly stepService: StepContract,
    private readonly eventPublisher: EventPublisherContract,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
  ) {}

  async execute(data: AgencyCreateData): Promise<AgencyEntity> {
    this.logger.log(`Creating agency: ${data.name}`);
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
    if (!result) throw new AgencyNotFoundError(saved.id);
    this.eventPublisher.publish('agency.created', result);
    this.logger.log(`Agency ${result.id} created successfully`);
    return result;
  }
}
