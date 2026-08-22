import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { SkillCliService } from '../services/skill-cli.service';

@Injectable()
export class FindOnlineSkillsUseCase {
  constructor(
    @InjectPinoLogger(FindOnlineSkillsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillCliService: SkillCliService,
  ) {}

  async execute(query: string): Promise<
    {
      name: string;
      description: string;
      repo: string;
    }[]
  > {
    this.logger.debug(`input=${JSON.stringify({ query })}`);
    try {
      const skills = await this.skillCliService.find(query);
      this.logger.debug(`completed`);
      return skills;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
