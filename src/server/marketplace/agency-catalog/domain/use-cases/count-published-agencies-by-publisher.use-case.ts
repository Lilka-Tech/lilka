import { Injectable } from '@nestjs/common';
import { AgencyCatalogRepository } from '../repositories/agency-catalog.repository';

@Injectable()
export class CountPublishedAgenciesByPublisherUseCase {
  constructor(private readonly repository: AgencyCatalogRepository) {}

  async execute(publisherId: string): Promise<number> {
    return this.repository.countPublishedByPublisherId(publisherId);
  }
}
