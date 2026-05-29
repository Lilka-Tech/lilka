import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AgencyCatalogEntryEntity } from '../../../agency-catalog/domain/entities/agency-catalog-entry.entity';
import { SkillCatalogEntryEntity } from '../../../skill-catalog/domain/entities/skill-catalog-entry.entity';
import { ListingLookupContract } from '../../domain/contracts/listing-lookup.contract';

@Injectable()
export class ListingLookupAdapter extends ListingLookupContract {
  constructor(
    @InjectRepository(AgencyCatalogEntryEntity)
    private readonly agencyRepo: Repository<AgencyCatalogEntryEntity>,
    @InjectRepository(SkillCatalogEntryEntity)
    private readonly skillRepo: Repository<SkillCatalogEntryEntity>,
  ) {
    super();
  }

  async countPublishedBySeller(sellerId: string): Promise<number> {
    const [agencies, skills] = await Promise.all([
      this.agencyRepo.count({ where: { publisherId: sellerId, status: 'published' } }),
      this.skillRepo.count({ where: { publisherId: sellerId, status: 'published' } }),
    ]);
    return agencies + skills;
  }
}
