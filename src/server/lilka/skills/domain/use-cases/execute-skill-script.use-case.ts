import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { SkillScriptService } from '../services/skill-script.service';

@Injectable()
export class ExecuteSkillScriptUseCase {
  constructor(
    @InjectPinoLogger(ExecuteSkillScriptUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillScriptService: SkillScriptService,
  ) {}

  async execute(skillId: string, scriptName: string, args: Record<string, string>): Promise<{ stdout: string; stderr: string }> {
    this.logger.debug(`input=${JSON.stringify({ skillId, scriptName })}`);
    try {
      const result = await this.skillScriptService.executeScript(skillId, scriptName, args);
      this.logger.debug(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
