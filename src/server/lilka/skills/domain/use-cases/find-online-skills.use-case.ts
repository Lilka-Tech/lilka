import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { SkillCliService } from '../services/skill-cli.service';

@Injectable()
export class FindOnlineSkillsUseCase {
  constructor(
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
    this.logger.info({ query }, 'Searching online skills');
    return this.skillCliService.find(query);
  }
}
