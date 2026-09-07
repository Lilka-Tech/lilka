import { SkillMutationService } from '../services/skill-mutation.service';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeleteResult } from 'typeorm';

import { SkillRepository } from '../repositories/skill.repository';

@Injectable()
export class DeleteSkillUseCase {
  constructor(
    @InjectPinoLogger(DeleteSkillUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepository,
    private readonly mutations: SkillMutationService,
  ) {}

  async execute(id: string): Promise<DeleteResult> {
    this.logger.debug(`input=${JSON.stringify({ id })}`);
    try {
      const current = await this.skillRepository.findById(id);
      if (current?.originCapabilityId) throw new BadRequestException('Plugin-projected skills are read-only; remove the source plugin instead');
      const result = await this.mutations.remove(id);

      this.logger.debug(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
