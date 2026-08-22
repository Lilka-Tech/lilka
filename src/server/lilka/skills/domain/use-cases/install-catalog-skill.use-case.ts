import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { SkillCatalogService } from '../services/skill-catalog.service';
import type { InstallCatalogSkillInput, InstallCatalogSkillOutput } from '../types/skill-catalog.types';

@Injectable()
export class InstallCatalogSkillUseCase {
  constructor(
    @InjectPinoLogger(InstallCatalogSkillUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillCatalogService: SkillCatalogService,
  ) {}

  async execute(input: InstallCatalogSkillInput): Promise<InstallCatalogSkillOutput> {
    this.logger.debug(`input=${JSON.stringify({ ref: input.ref })}`);
    const result = await this.skillCatalogService.install(input);
    this.logger.debug(`completed`);
    return result;
  }
}
