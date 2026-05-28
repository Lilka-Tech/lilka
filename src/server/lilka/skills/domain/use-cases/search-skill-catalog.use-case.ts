import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { SkillCatalogService } from '../services/skill-catalog.service';
import type { SearchSkillCatalogInput, SkillCatalogResult } from '../types/skill-catalog.types';

@Injectable()
export class SearchSkillCatalogUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillCatalogService: SkillCatalogService,
  ) {}

  async execute(input: SearchSkillCatalogInput): Promise<SkillCatalogResult[]> {
    this.logger.info(`input=${JSON.stringify({ query: input.query })}`);
    const result = await this.skillCatalogService.search(input);
    this.logger.info(`completed`);
    return result;
  }
}
