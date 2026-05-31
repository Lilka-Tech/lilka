import { Injectable } from '@nestjs/common';
import { CountPublishedAgenciesByPublisherUseCase } from '../../../agency-catalog/domain/use-cases/count-published-agencies-by-publisher.use-case';
import { CountPublishedSkillsByPublisherUseCase } from '../../../skill-catalog/domain/use-cases/count-published-skills-by-publisher.use-case';
import { ListingLookupContract } from '../../domain/contracts/listing-lookup.contract';

@Injectable()
export class ListingLookupAdapter extends ListingLookupContract {
  constructor(
    private readonly countPublishedAgenciesByPublisher: CountPublishedAgenciesByPublisherUseCase,
    private readonly countPublishedSkillsByPublisher: CountPublishedSkillsByPublisherUseCase,
  ) {
    super();
  }

  async countPublishedBySeller(sellerId: string): Promise<number> {
    const [agencies, skills] = await Promise.all([
      this.countPublishedAgenciesByPublisher.execute(sellerId),
      this.countPublishedSkillsByPublisher.execute(sellerId),
    ]);
    return agencies + skills;
  }
}
