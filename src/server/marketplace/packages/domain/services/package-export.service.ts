import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { AgencyPackageMapper } from '../../outbound/mappers/agency-package.mapper';
import { AgentPackageMapper } from '../../outbound/mappers/agent-package.mapper';
import { SkillPackageMapper } from '../../outbound/mappers/skill-package.mapper';
import type { LilkaPackage, PackageAgent, PackageCommand, PackageSkill } from '../types/package.types';

const MAX_SUBAGENCY_DEPTH = 5;

@Injectable()
export class PackageExportService {
  constructor(
    @InjectRepository(AgencyEntity)
    private readonly agencyRepository: Repository<AgencyEntity>,
    @InjectRepository(AgentEntity)
    private readonly agentRepository: Repository<AgentEntity>,
    @InjectRepository(SkillEntity)
    private readonly skillRepository: Repository<SkillEntity>,
    @InjectRepository(CommandEntity)
    private readonly commandRepository: Repository<CommandEntity>,
  ) {}

  async exportAgency(id: string): Promise<LilkaPackage> {
    const agency = await this.agencyRepository.findOne({
      where: { id },
      relations: [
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
      ],
    });

    if (!agency) throw new Error(`Agency '${id}' not found`);

    const agents = new Map<string, PackageAgent>();
    const skills = new Map<string, PackageSkill>();
    const visitedAgencies = new Set<string>();

    this.collectDependencies(agency, agents, skills, visitedAgencies, 0);

    const agentNames = [...agents.keys()];
    const commands = await this.collectCommands(agentNames);

    return {
      version: '1.0',
      type: 'agency',
      exportedAt: new Date(),
      agency: AgencyPackageMapper.toPackageAgency(agency),
      agents: [...agents.values()],
      skills: [...skills.values()],
      commands,
    };
  }

  async exportAgent(id: string): Promise<LilkaPackage> {
    const agent = await this.agentRepository.findOne({
      where: { id },
      relations: ['model', 'model.provider', 'toolPermissions', 'toolPermissions.tool', 'skills', 'skills.group', 'skills.files'],
    });

    if (!agent) throw new Error(`Agent '${id}' not found`);

    const packageAgent = AgentPackageMapper.toPackageAgent(agent);
    const skills = (agent.skills ?? []).map((skill) => SkillPackageMapper.toPackageSkill(skill));
    const commands = await this.collectCommands([agent.name]);

    return {
      version: '1.0',
      type: 'agent',
      exportedAt: new Date(),
      agent: packageAgent,
      agents: [],
      skills,
      commands,
    };
  }

  async exportSkill(id: string): Promise<LilkaPackage> {
    const skill = await this.skillRepository.findOne({
      where: { id },
      relations: ['group', 'files'],
    });

    if (!skill) throw new Error(`Skill '${id}' not found`);

    return {
      version: '1.0',
      type: 'skill',
      exportedAt: new Date(),
      skill: SkillPackageMapper.toPackageSkill(skill),
      agents: [],
      skills: [],
      commands: [],
    };
  }

  private collectDependencies(
    agency: AgencyEntity,
    agents: Map<string, PackageAgent>,
    skills: Map<string, PackageSkill>,
    visitedAgencies: Set<string>,
    depth: number,
  ): void {
    if (visitedAgencies.has(agency.id) || depth > MAX_SUBAGENCY_DEPTH) return;
    visitedAgencies.add(agency.id);

    for (const step of agency.steps ?? []) {
      this.collectStepDependencies(step, agents, skills, visitedAgencies, depth);
    }
  }

  private collectStepDependencies(
    // biome-ignore lint/suspicious/noExplicitAny: loosely-typed agency step graph traversal
    step: any,
    agents: Map<string, PackageAgent>,
    skills: Map<string, PackageSkill>,
    visitedAgencies: Set<string>,
    depth: number,
  ): void {
    if (step.agent && !agents.has(step.agent.name)) {
      agents.set(step.agent.name, AgentPackageMapper.toPackageAgent(step.agent));
      for (const skill of step.agent.skills ?? []) {
        if (!skills.has(skill.name)) {
          skills.set(skill.name, SkillPackageMapper.toPackageSkill(skill));
        }
      }
    }

    if (step.subAgency) {
      this.collectDependencies(step.subAgency, agents, skills, visitedAgencies, depth + 1);
    }

    for (const child of step.parallelChildren ?? []) {
      this.collectStepDependencies(child, agents, skills, visitedAgencies, depth);
    }
  }

  private async collectCommands(agentNames: string[]): Promise<PackageCommand[]> {
    if (agentNames.length === 0) return [];

    const commands = await this.commandRepository.find({ relations: ['agent'] });

    return commands
      .filter((cmd) => agentNames.includes(cmd.agent?.name))
      .map((cmd) => ({
        name: cmd.name,
        description: cmd.description,
        inputTemplate: cmd.inputTemplate ?? null,
        agentRef: cmd.agent.name,
      }));
  }
}
