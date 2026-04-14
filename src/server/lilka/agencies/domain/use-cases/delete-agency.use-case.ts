import { Injectable, Logger } from '@nestjs/common';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { AgencyRepository } from '../repositories/agency.repository';

@Injectable()
export class DeleteAgencyUseCase {
  private readonly logger = new Logger(DeleteAgencyUseCase.name);

  constructor(
    private readonly agencyRepository: AgencyRepository,
    private readonly eventPublisher: EventPublisherContract,
  ) {}

  async execute(id: string): Promise<void> {
    this.logger.log(`Deleting agency: ${id}`);
    await this.agencyRepository.delete(id);
    this.eventPublisher.publish('agency.deleted', id);
    this.logger.log(`Agency ${id} deleted successfully`);
  }
}
