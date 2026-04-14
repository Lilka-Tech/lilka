import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgentPackageMapperContract } from '../contracts/agent-package-mapper.contract';
import { SkillPackageMapperContract } from '../contracts/skill-package-mapper.contract';
import { PackagesRepository } from '../repositories/packages.repository';
import type { LilkaPackage, PackageCommand } from '../types/package.types';

@Injectable()
export class ExportAgentUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly packagesRepository: PackagesRepository,
    @Inject(AgentPackageMapperContract)
    private readonly agentPackageMapper: AgentPackageMapperContract,
    @Inject(SkillPackageMapperContract)
    private readonly skillPackageMapper: SkillPackageMapperContract,
  ) {
    this.logger.setContext(ExportAgentUseCase.name);
  }

  async execute(id: string): Promise<LilkaPackage> {
    this.logger.info(`Exporting agent ${id}`);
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
