import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { LilkaPackage, PackageAgent, PackageCommand, PackageSkill } from '@/server/lilka/packages/domain/types/package.types';
import { PackageBuilderContract } from '../../domain/contracts/package-builder.contract';
import { type AgencyExportView, PackageResourceContract, type StepExportView } from '../../domain/contracts/package-resource.contract';
import { AgencyPackageMapper } from '../mappers/agency-package.mapper';
import { AgentPackageMapper } from '../mappers/agent-package.mapper';
import { SkillPackageMapper } from '../mappers/skill-package.mapper';

const MAX_SUBAGENCY_DEPTH = 5;

@Injectable()
export class PackageBuilderAdapter implements PackageBuilderContract {
  constructor(
    @InjectPinoLogger(PackageBuilderAdapter.name)
    private readonly logger: PinoLogger,
    private readonly packagesResource: PackageResourceContract,
    private readonly agencyPackageMapper: AgencyPackageMapper,
    private readonly agentPackageMapper: AgentPackageMapper,
    private readonly skillPackageMapper: SkillPackageMapper,
  ) {}

  async buildAgencyPackage(id: string, semver: string): Promise<LilkaPackage> {
    this.logger.info(`input=${JSON.stringify({ id, semver })}`);
    const agency = await this.packagesResource.findAgencyForExport(id);

    if (!agency) {
      this.logger.error(`error=Agency '${id}' not found`);
      throw new Error(`Agency '${id}' not found`);
    }

    const agents = new Map<string, PackageAgent>();
    const skills = new Map<string, PackageSkill>();
    const visitedAgencies = new Set<string>();

    this.collectDependencies(agency, agents, skills, visitedAgencies, 0);

    const agentNames = [...agents.keys()];
    const commands = await this.collectCommands(agentNames);

    const packageAgency = this.agencyPackageMapper.toPackageAgency(agency);
    const result = {
      manifestVersion: '1.0' as const,
      semver,
      entrypoint: { kind: 'flow' as const, name: packageAgency.name },
      type: 'agency' as const,
      exportedAt: new Date(),
      agency: packageAgency,
      agents: [...agents.values()],
      skills: [...skills.values()],
      commands,
    };
    this.logger.info(`completed`);
    return result;
  }

  async buildAgentPackage(id: string, semver: string): Promise<LilkaPackage> {
    this.logger.info(`input=${JSON.stringify({ id, semver })}`);
    const agent = await this.packagesResource.findAgentForExport(id);

    if (!agent) {
      this.logger.error(`error=Agent '${id}' not found`);
      throw new Error(`Agent '${id}' not found`);
    }

    const packageAgent = this.agentPackageMapper.toPackageAgent(agent);
    const skills = (agent.skills ?? []).map((skill) => this.skillPackageMapper.toPackageSkill(skill));
    const commands = await this.collectCommands([agent.name]);

    const result = {
      manifestVersion: '1.0' as const,
      semver,
      entrypoint: { kind: 'agent' as const, name: packageAgent.name },
      type: 'agent' as const,
      exportedAt: new Date(),
      agent: packageAgent,
      agents: [] as never[],
      skills,
      commands,
    };
    this.logger.info(`completed`);
    return result;
  }

  async buildSkillPackage(id: string, semver: string): Promise<LilkaPackage> {
    this.logger.info(`input=${JSON.stringify({ id, semver })}`);
    const skill = await this.packagesResource.findSkillForExport(id);

    if (!skill) {
      this.logger.error(`error=Skill '${id}' not found`);
      throw new Error(`Skill '${id}' not found`);
    }

    const packageSkill = this.skillPackageMapper.toPackageSkill(skill);
    const result = {
      manifestVersion: '1.0' as const,
      semver,
      entrypoint: { kind: 'skill' as const, name: packageSkill.name },
      type: 'skill' as const,
      exportedAt: new Date(),
      skill: packageSkill,
      agents: [] as never[],
      skills: [] as never[],
      commands: [] as never[],
    };
    this.logger.info(`completed`);
    return result;
  }

  private collectDependencies(
    agency: AgencyExportView,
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
    step: StepExportView,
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
    const commands = await this.packagesResource.findCommandsByAgentNames(agentNames);

    return commands.map((cmd) => ({
      name: cmd.name,
      description: cmd.description,
      inputTemplate: cmd.inputTemplate ?? null,
      agentRef: cmd.agent.name,
    }));
  }
}
