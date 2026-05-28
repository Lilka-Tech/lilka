import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { SkillCatalogService } from '../services/skill-catalog.service';
import type { ExecuteSkillCatalogScriptInput, ExecuteSkillCatalogScriptOutput } from '../types/skill-catalog.types';

@Injectable()
export class ExecuteSkillCatalogScriptUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillCatalogService: SkillCatalogService,
  ) {}

  async execute(input: ExecuteSkillCatalogScriptInput): Promise<ExecuteSkillCatalogScriptOutput> {
    this.logger.info(`input=${JSON.stringify({ ref: input.ref, scriptName: input.scriptName })}`);
    const result = await this.skillCatalogService.executeScript(input);
    this.logger.info(`completed`);
    return result;
  }
}
