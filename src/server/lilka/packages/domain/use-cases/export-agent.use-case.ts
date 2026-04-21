import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgentPackageMapperContract } from '../contracts/agent-package-mapper.contract';
import { SkillPackageMapperContract } from '../contracts/skill-package-mapper.contract';
import { PackageRepository } from '../repositories/package.repository';
import type { LilkaPackage, PackageCommand } from '../types/package.types';

@Injectable()
export class ExportAgentUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly packagesRepository: PackageRepository,
    @Inject(AgentPackageMapperContract)
    private readonly agentPackageMapper: AgentPackageMapperContract,
    @Inject(SkillPackageMapperContract)
    private readonly skillPackageMapper: SkillPackageMapperContract,
  ) {}

  async execute(id: string, semver = '1.0.0'): Promise<LilkaPackage> {
    this.logger.info(`input=${JSON.stringify({ id, semver })}`);
    try {
      const agent = await this.packagesRepository.findAgentForExport(id);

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
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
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
