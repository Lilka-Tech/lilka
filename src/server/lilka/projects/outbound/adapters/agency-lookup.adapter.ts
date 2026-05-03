import { Injectable } from '@nestjs/common';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import { AgencyLookupContract } from '../../domain/contracts/agency-lookup.contract';

@Injectable()
export class AgencyLookupAdapter implements AgencyLookupContract {
  constructor(private readonly agencyRepository: AgencyRepository) {}

  async findAgencyById(id: string): Promise<{ id: string } | null> {
    const agency = await this.agencyRepository.findByIdBare(id);
    if (!agency) {
      return null;
    }
    return { id: agency.id };
  }
}
