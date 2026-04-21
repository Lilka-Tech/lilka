import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import type { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { AgencyPackageMapperContract } from '../contracts/agency-package-mapper.contract';
import { AgentPackageMapperContract } from '../contracts/agent-package-mapper.contract';
import { SkillPackageMapperContract } from '../contracts/skill-package-mapper.contract';
import { PackageRepository } from '../repositories/package.repository';
import type { LilkaPackage, PackageAgent, PackageCommand, PackageSkill } from '../types/package.types';

const MAX_SUBAGENCY_DEPTH = 5;

@Injectable()
export class ExportAgencyUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly packagesRepository: PackageRepository,
    @Inject(AgencyPackageMapperContract)
    private readonly agencyPackageMapper: AgencyPackageMapperContract,
    @Inject(AgentPackageMapperContract)
    private readonly agentPackageMapper: AgentPackageMapperContract,
    @Inject(SkillPackageMapperContract)
    private readonly skillPackageMapper: SkillPackageMapperContract,
  ) {}

  async execute(id: string, semver = '1.0.0'): Promise<LilkaPackage> {
    this.logger.info(`input=${JSON.stringify({ id, semver })}`);
    try {
      const agency = await this.packagesRepository.findAgencyForExport(id);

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
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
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
