import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeleteResult } from 'typeorm';

import { SkillRepository } from '../repositories/skill.repository';

@Injectable()
export class DeleteSkillUseCase {
  constructor(
    @InjectPinoLogger(DeleteSkillUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepository,
  ) {}

  async execute(id: string): Promise<DeleteResult> {
    this.logger.debug(`input=${JSON.stringify({ id })}`);
    try {
      const result = await this.skillRepository.delete(id);

      this.logger.debug(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
