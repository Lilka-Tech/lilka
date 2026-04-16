import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { SkillServiceContract } from '../../domain/contracts/skill-service.contract';
import { SkillEntity } from '../../domain/entities/skill.entity';
import { SkillRepository } from '../../domain/repositories/skill.repository';
import { SkillGroupRepository } from '../../domain/repositories/skill-group.repository';

@Injectable()
export class SkillAdapter extends SkillServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillRepository: SkillRepository,
    private readonly skillGroupRepository: SkillGroupRepository,
  ) {
    super();
  }

  async findByIds(ids: string[]): Promise<SkillEntity[]> {
    this.logger.info({ count: ids.length }, 'Fetching skills by IDs');
    return this.skillRepository.findByIds(ids);
  }

  async findByGroup(groupId: string): Promise<SkillEntity[]> {
    this.logger.info({ groupId }, 'Fetching skills for group');
    const group = await this.skillGroupRepository.findById(groupId);
    return group?.skills ?? [];
  }
}
