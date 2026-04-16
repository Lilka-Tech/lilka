import { Injectable } from '@nestjs/common';
import { AgencyRepository } from '../repositories/agency.repository';

@Injectable()
export class AgencyDeletionService {
  constructor(private readonly agencyRepository: AgencyRepository) {}

  async deleteAgency(id: string): Promise<void> {
    await this.agencyRepository.delete(id);
  }
}
