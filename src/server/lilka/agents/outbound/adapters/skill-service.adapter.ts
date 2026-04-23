import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { SkillServiceContract as SkillsModuleSkillServiceContract } from '@/server/lilka/skills/domain/contracts/skill-service.contract';
import { SkillServiceContract } from '../../domain/contracts/skill-service.contract';
import type { AgentEntity } from '../../domain/entities/agent.entity';

type AgentSkill = AgentEntity['skills'][number];

@Injectable()
export class SkillServiceAdapter implements SkillServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly skillsService: SkillsModuleSkillServiceContract,
  ) {}

  async findByIds(ids: string[]): Promise<AgentSkill[]> {
    this.logger.info(`input=${JSON.stringify(ids)}`);
    const result = await this.skillsService.findByIds(ids);
    this.logger.info('completed');
    return result as AgentSkill[];
  }
}
