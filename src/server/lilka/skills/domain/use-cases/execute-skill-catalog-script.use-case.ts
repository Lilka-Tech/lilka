import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ExecuteSkillCatalogScriptInput, ExecuteSkillCatalogScriptOutput } from '../dtos/skill-catalog.dto';
import { SkillCatalogService } from '../services/skill-catalog.service';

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
