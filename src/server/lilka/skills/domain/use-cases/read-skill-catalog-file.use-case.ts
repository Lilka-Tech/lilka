import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ReadSkillCatalogInput, ReadSkillCatalogOutput } from '../dtos/skill-catalog.dto';
import { SkillCatalogService } from '../services/skill-catalog.service';

@Injectable()
export class ReadSkillCatalogFileUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillCatalogService: SkillCatalogService,
  ) {}

  async execute(input: ReadSkillCatalogInput): Promise<ReadSkillCatalogOutput> {
    this.logger.info(`input=${JSON.stringify({ ref: input.ref, path: input.path ?? 'SKILL.md' })}`);
    const result = await this.skillCatalogService.read(input);
    this.logger.info(`completed`);
    return result;
  }
}
