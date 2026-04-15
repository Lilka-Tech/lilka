import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { In, Repository } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';

const AGENCY_EXPORT_RELATIONS = [
  'steps',
  'steps.agent',
  'steps.agent.model',
  'steps.agent.model.provider',
  'steps.agent.toolPermissions',
  'steps.agent.toolPermissions.tool',
  'steps.agent.skills',
  'steps.agent.skills.group',
  'steps.agent.skills.files',
  'steps.subAgency',
  'steps.subAgency.steps',
  'steps.returnToStep',
  'steps.parent',
  'steps.parallelChildren',
  'steps.parallelChildren.agent',
  'steps.parallelChildren.agent.model',
  'steps.parallelChildren.agent.model.provider',
  'steps.parallelChildren.agent.toolPermissions',
  'steps.parallelChildren.agent.toolPermissions.tool',
  'steps.parallelChildren.agent.skills',
  'steps.parallelChildren.agent.skills.group',
  'steps.parallelChildren.agent.skills.files',
  'steps.parallelChildren.parent',
] as const;

const AGENT_EXPORT_RELATIONS = [
  'model',
  'model.provider',
  'toolPermissions',
  'toolPermissions.tool',
  'skills',
  'skills.group',
  'skills.files',
] as const;

const SKILL_EXPORT_RELATIONS = ['group', 'files'] as const;

@Injectable()
export class PackagesRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(AgencyEntity)
    private readonly agencyRepo: Repository<AgencyEntity>,
    @InjectRepository(AgentEntity)
    private readonly agentRepo: Repository<AgentEntity>,
    @InjectRepository(SkillEntity)
    private readonly skillRepo: Repository<SkillEntity>,
    @InjectRepository(CommandEntity)
    private readonly commandRepo: Repository<CommandEntity>,
    @InjectRepository(ModelEntity)
    private readonly modelRepo: Repository<ModelEntity>,
    @InjectRepository(ToolEntity)
    private readonly toolRepo: Repository<ToolEntity>,
  ) {
    this.logger.setContext(PackagesRepository.name);
  }

  // ----- Export lookups -----

  async findAgencyForExport(id: string): Promise<AgencyEntity | null> {
    this.logger.info(`Fetching agency ${id} for export`);
    return this.agencyRepo.findOne({
      where: { id },
      relations: [...AGENCY_EXPORT_RELATIONS],
    });
  }

  async findAgentForExport(id: string): Promise<AgentEntity | null> {
    return this.agentRepo.findOne({
      where: { id },
      relations: [...AGENT_EXPORT_RELATIONS],
    });
  }

  async findSkillForExport(id: string): Promise<SkillEntity | null> {
    return this.skillRepo.findOne({
      where: { id },
      relations: [...SKILL_EXPORT_RELATIONS],
    });
  }

  async findCommandsByAgentNames(agentNames: string[]): Promise<CommandEntity[]> {
    if (agentNames.length === 0) return [];
    return this.commandRepo.find({
      where: { agent: { name: In(agentNames) } },
      relations: ['agent'],
    });
  }

  // ----- External ref lookups (used by validator + import) -----

  async findModelByNameWithProvider(name: string): Promise<ModelEntity | null> {
    return this.modelRepo.findOne({
      where: { name },
      relations: ['provider'],
    });
  }

  async findToolByName(name: string): Promise<ToolEntity | null> {
    return this.toolRepo.findOne({ where: { name } });
  }
}
