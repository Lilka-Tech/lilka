import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { InstallCatalogSkillInput, InstallCatalogSkillOutput } from '../dtos/skill-catalog.dto';
import { SkillCatalogService } from '../services/skill-catalog.service';

@Injectable()
export class InstallCatalogSkillUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillCatalogService: SkillCatalogService,
  ) {}

  async execute(input: InstallCatalogSkillInput): Promise<InstallCatalogSkillOutput> {
    this.logger.info(`input=${JSON.stringify({ ref: input.ref })}`);
    const result = await this.skillCatalogService.install(input);
    this.logger.info(`completed`);
    return result;
  }
}
