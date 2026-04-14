import { Injectable, Logger } from '@nestjs/common';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';
import { QueryAgencyByIdUseCase } from './query-agency-by-id.use-case';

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
export class UpdateAgencyUseCase {
  private readonly logger = new Logger(UpdateAgencyUseCase.name);

  constructor(
    private readonly agencyRepository: AgencyRepository,
    private readonly eventPublisher: EventPublisherContract,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
  ) {}

  async execute(data: AgencyUpdateData): Promise<AgencyEntity | null> {
    this.logger.log(`Updating agency: ${data.id}`);
    const updateData = Object.fromEntries(
      Object.entries(data).filter(([k, v]) => v !== undefined && k !== 'id'),
    ) as Partial<AgencyEntity>;

    await this.agencyRepository.update(data.id, updateData);
    const result = await this.queryAgencyByIdUseCase.execute(data.id);
    if (result) this.eventPublisher.publish('agency.updated', result);
    this.logger.log(`Agency ${data.id} update ${result ? 'successful' : 'not found'}`);
    return result;
  }
}
