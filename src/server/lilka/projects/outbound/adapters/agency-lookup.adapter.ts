import { Injectable } from '@nestjs/common';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyLookupContract } from '../../domain/contracts/agency-lookup.contract';

@Injectable()
export class AgencyLookupAdapter implements AgencyLookupContract {
  constructor(private readonly agencyRepository: AgencyRepository) {}

  async findAgencyById(id: string): Promise<{ id: string; projectId?: string | null } | null> {
    const agency = await this.agencyRepository.findById(id as UUID);
    if (!agency) {
      return null;
    }
    return { id: agency.id, projectId: agency.projectId };
  }
}
