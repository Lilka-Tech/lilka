import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { assertSystem2Allowed } from '@/server/shared/modules/ai/system2-execution-policy';
import { SkillCatalogService } from '../services/skill-catalog.service';
import type { ExecuteSkillCatalogScriptInput, ExecuteSkillCatalogScriptOutput } from '../types/skill-catalog.types';

@Injectable()
export class ExecuteSkillCatalogScriptUseCase {
  constructor(
    @InjectPinoLogger(ExecuteSkillCatalogScriptUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillCatalogService: SkillCatalogService,
  ) {}

  async execute(input: ExecuteSkillCatalogScriptInput): Promise<ExecuteSkillCatalogScriptOutput> {
    assertSystem2Allowed('opaque_skill_script');
    this.logger.debug(`input=${JSON.stringify({ ref: input.ref, scriptName: input.scriptName })}`);
    const result = await this.skillCatalogService.executeScript(input);
    this.logger.debug(`completed`);
    return result;
  }
}
