import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { SkillCatalogService } from '../services/skill-catalog.service';
import type { SearchSkillCatalogInput, SkillCatalogResult } from '../types/skill-catalog.types';

@Injectable()
export class SearchSkillCatalogUseCase {
  constructor(
    @InjectPinoLogger(SearchSkillCatalogUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillCatalogService: SkillCatalogService,
  ) {}

  async execute(input: SearchSkillCatalogInput): Promise<SkillCatalogResult[]> {
    this.logger.debug(`input=${JSON.stringify({ query: input.query })}`);
    const result = await this.skillCatalogService.search(input);
    this.logger.debug(`completed`);
    return result;
  }
}
