import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import type { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { AgencyPackageMapperContract } from '../contracts/agency-package-mapper.contract';
import { AgentPackageMapperContract } from '../contracts/agent-package-mapper.contract';
import { SkillPackageMapperContract } from '../contracts/skill-package-mapper.contract';
import { PackagesRepository } from '../repositories/packages.repository';
import type {
  LilkaPackage,
  PackageAgent,
  PackageCommand,
  PackageSkill,
} from '../types/package.types';

const MAX_SUBAGENCY_DEPTH = 5;

@Injectable()
export class PackageExportService {
  private readonly logger = new Logger(PackageExportService.name);

  constructor(
    private readonly packagesRepository: PackagesRepository,
    @Inject(AgencyPackageMapperContract)
    private readonly agencyPackageMapper: AgencyPackageMapperContract,
    @Inject(AgentPackageMapperContract)
    private readonly agentPackageMapper: AgentPackageMapperContract,
    @Inject(SkillPackageMapperContract)
    private readonly skillPackageMapper: SkillPackageMapperContract,
  ) {}

  async exportAgency(id: string): Promise<LilkaPackage> {
    this.logger.log(`Exporting agency ${id}`);
    const agency = await this.packagesRepository.findAgencyForExport(id);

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
      agency: this.agencyPackageMapper.toPackageAgency(agency),
      agents: [...agents.values()],
      skills: [...skills.values()],
      commands,
    };
  }

  async exportAgent(id: string): Promise<LilkaPackage> {
    const agent = await this.packagesRepository.findAgentForExport(id);

    if (!agent) throw new Error(`Agent '${id}' not found`);

    const packageAgent = this.agentPackageMapper.toPackageAgent(agent);
    const skills = (agent.skills ?? []).map((skill) =>
      this.skillPackageMapper.toPackageSkill(skill),
    );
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
    const skill = await this.packagesRepository.findSkillForExport(id);

    if (!skill) throw new Error(`Skill '${id}' not found`);

    return {
      version: '1.0',
      type: 'skill',
      exportedAt: new Date(),
      skill: this.skillPackageMapper.toPackageSkill(skill),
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
    if (visitedAgencies.has(agency.id) || depth >= MAX_SUBAGENCY_DEPTH) return;
    visitedAgencies.add(agency.id);

    for (const step of agency.steps ?? []) {
      this.collectStepDependencies(step, agents, skills, visitedAgencies, depth);
    }
  }

  private collectStepDependencies(
    step: StepEntity,
    agents: Map<string, PackageAgent>,
    skills: Map<string, PackageSkill>,
    visitedAgencies: Set<string>,
    depth: number,
  ): void {
    if (step.agent && !agents.has(step.agent.name)) {
      agents.set(step.agent.name, this.agentPackageMapper.toPackageAgent(step.agent));
      for (const skill of step.agent.skills ?? []) {
        if (!skills.has(skill.name)) {
          skills.set(skill.name, this.skillPackageMapper.toPackageSkill(skill));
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
    const commands = await this.packagesRepository.findCommandsByAgentNames(agentNames);

    return commands.map((cmd) => ({
      name: cmd.name,
      description: cmd.description,
      inputTemplate: cmd.inputTemplate ?? null,
      agentRef: cmd.agent.name,
    }));
  }
}
