import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { type ManifestScript, SkillScriptService } from '../services/skill-script.service';

@Injectable()
export class GetSkillScriptsUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillScriptService: SkillScriptService,
  ) {}

  async execute(skillId: string): Promise<ManifestScript[]> {
    this.logger.info({ skillId }, 'Fetching skill scripts');
    return this.skillScriptService.getSkillScripts(skillId);
  }
}
