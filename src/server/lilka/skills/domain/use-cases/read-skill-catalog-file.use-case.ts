import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { SkillCatalogService } from '../services/skill-catalog.service';
import type { ReadSkillCatalogInput, ReadSkillCatalogOutput } from '../types/skill-catalog.types';

@Injectable()
export class ReadSkillCatalogFileUseCase {
  constructor(
    @InjectPinoLogger(ReadSkillCatalogFileUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillCatalogService: SkillCatalogService,
  ) {}

  async execute(input: ReadSkillCatalogInput): Promise<ReadSkillCatalogOutput> {
    this.logger.debug(`input=${JSON.stringify({ ref: input.ref, path: input.path ?? 'SKILL.md' })}`);
    const result = await this.skillCatalogService.read(input);
    this.logger.debug(`completed`);
    return result;
  }
}
