import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { SkillCliService } from '../services/skill-cli.service';

@Injectable()
export class InstallSkillUseCase {
  constructor(
    @InjectPinoLogger(InstallSkillUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillCliService: SkillCliService,
  ) {}

  async execute(repo: string, skillName?: string): Promise<void> {
    this.logger.debug(`input=${JSON.stringify({ repo, skillName })}`);
    try {
      await this.skillCliService.install(repo, skillName);
      this.logger.debug(`completed`);
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
