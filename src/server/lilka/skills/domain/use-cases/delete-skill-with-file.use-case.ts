import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { SkillRepository } from '../repositories/skill.repository';
import { SkillFileSyncService } from '../services/skill-file-sync.service';
import { DeleteSkillUseCase } from './delete-skill.use-case';

@Injectable()
export class DeleteSkillWithFileUseCase {
  constructor(
    @InjectPinoLogger(DeleteSkillWithFileUseCase.name)
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepository,
    private readonly fileSyncService: SkillFileSyncService,
    private readonly deleteSkillUseCase: DeleteSkillUseCase,
  ) {}

  async execute(id: string): Promise<void> {
    this.logger.debug(`input=${JSON.stringify({ id })}`);
    try {
      const skill = await this.skillRepository.findById(id);
      if (!skill) {
        this.logger.warn(`error=Skill ${id} not found`);
        return;
      }
      if (skill.originCapabilityId) throw new BadRequestException('Plugin-projected skills are read-only; remove the source plugin instead');
      await this.deleteSkillUseCase.execute(id);
      this.logger.debug(`completed`);
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
