import { Injectable } from '@nestjs/common';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';
import { QueryAgencyByIdUseCase } from './query-agency-by-id.use-case';
import { PinoLogger } from 'nestjs-pino';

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
  constructor(
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
    private readonly eventPublisher: EventPublisherContract,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
  ) {
    this.logger.setContext(UpdateAgencyUseCase.name);}

  async execute(data: AgencyUpdateData): Promise<AgencyEntity | null> {
    this.logger.info(`Updating agency: ${data.id}`);
    const updateData = Object.fromEntries(
      Object.entries(data).filter(([k, v]) => v !== undefined && k !== 'id'),
    ) as Partial<AgencyEntity>;

    await this.agencyRepository.update(data.id, updateData);
    const result = await this.queryAgencyByIdUseCase.execute(data.id);
    if (result) this.eventPublisher.publish('agency.updated', result);
    this.logger.info(`Agency ${data.id} update ${result ? 'successful' : 'not found'}`);
    return result;
  }
}
