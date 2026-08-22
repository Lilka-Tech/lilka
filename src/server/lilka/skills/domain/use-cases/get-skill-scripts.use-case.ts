import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type ManifestScript, SkillScriptService } from '../services/skill-script.service';

@Injectable()
export class GetSkillScriptsUseCase {
  constructor(
    @InjectPinoLogger(GetSkillScriptsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillScriptService: SkillScriptService,
  ) {}

  async execute(skillId: string): Promise<ManifestScript[]> {
    this.logger.debug(`input=${JSON.stringify({ skillId })}`);
    try {
      const scripts = await this.skillScriptService.getSkillScripts(skillId);
      this.logger.debug(`completed`);
      return scripts;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
