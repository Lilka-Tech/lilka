import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { SkillScriptService } from '../services/skill-script.service';

@Injectable()
export class ExecuteSkillScriptUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillScriptService: SkillScriptService,
  ) {}

  async execute(
    skillId: string,
    scriptName: string,
    args: Record<string, string>,
  ): Promise<{ stdout: string; stderr: string }> {
    this.logger.info({ skillId, scriptName }, 'Executing skill script');
    return this.skillScriptService.executeScript(skillId, scriptName, args);
  }
}
