import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { SkillCliService } from '../services/skill-cli.service';

@Injectable()
export class InstallSkillUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillCliService: SkillCliService,
  ) {}

  async execute(repo: string, skillName?: string): Promise<void> {
    this.logger.info({ repo, skillName }, 'Installing skill');
    await this.skillCliService.install(repo, skillName);
  }
}
