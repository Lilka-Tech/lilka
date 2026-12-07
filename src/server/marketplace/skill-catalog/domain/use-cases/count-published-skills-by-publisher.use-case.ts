import { Injectable } from '@nestjs/common';
import { SkillCatalogRepository } from '../repositories/skill-catalog.repository';

@Injectable()
export class CountPublishedSkillsByPublisherUseCase {
  constructor(private readonly repository: SkillCatalogRepository) {}

  async execute(publisherId: string): Promise<number> {
    return this.repository.countPublishedByPublisherId(publisherId);
  }
}
