import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ModelEntity } from '@/server/modules/lilka/models/domain/entities/model.entity';
import { ToolEntity } from '@/server/modules/lilka/tools/domain/entities/tool.entity';
import type {
  LilkaPackage,
  PackageAgency,
  PackageAgent,
  PackageStep,
  PackageValidationResult,
} from '../types/package.types';

@Injectable()
export class PackageValidatorService {
  constructor(
    @InjectRepository(ModelEntity)
    private readonly modelRepository: Repository<ModelEntity>,
    @InjectRepository(ToolEntity)
    private readonly toolRepository: Repository<ToolEntity>,
  ) {}

  async validate(pkg: LilkaPackage): Promise<PackageValidationResult> {
    const errors: string[] = [];
    const warnings: string[] = [];

    const agentNames = new Set(pkg.agents.map((a) => a.name));
    const skillNames = new Set(pkg.skills.map((s) => s.name));

    const allAgents = [...pkg.agents];
    if (pkg.type === 'agent' && pkg.agent) allAgents.push(pkg.agent);

    for (const agent of allAgents) {
      this.validateAgentRefs(agent, skillNames, errors);
    }

    if (pkg.type === 'agency' && pkg.agency) {
      this.validateAgencyRefs(pkg.agency, agentNames, errors);
    }

    if (errors.length > 0) {
      return { valid: false, compatible: false, errors, warnings };
    }

    await this.resolveExternalRefs(allAgents, warnings);

    return {
      valid: true,
      compatible: warnings.length === 0,
      errors,
      warnings,
    };
  }

  private validateAgentRefs(
    agent: PackageAgent,
    skillNames: Set<string>,
    errors: string[],
  ): void {
    for (const skillRef of agent.skillRefs) {
      if (!skillNames.has(skillRef)) {
        errors.push(
          `Agent '${agent.name}' references skill '${skillRef}' which is not included in the package`,
        );
      }
    }
  }

  private validateAgencyRefs(
    agency: PackageAgency,
    agentNames: Set<string>,
    errors: string[],
  ): void {
    const stepNames = this.collectStepNames(agency.steps);
    for (const step of agency.steps) {
      this.validateStepRefs(step, agentNames, stepNames, errors);
    }
  }

  private validateStepRefs(
    step: PackageStep,
    agentNames: Set<string>,
    stepNames: Set<string>,
    errors: string[],
  ): void {
    if (step.agentRef && !agentNames.has(step.agentRef)) {
      errors.push(
        `Step '${step.name}' references agent '${step.agentRef}' which is not included in the package`,
      );
    }
    if (step.returnToStepRef && !stepNames.has(step.returnToStepRef)) {
      errors.push(
        `Step '${step.name}' references returnToStep '${step.returnToStepRef}' which does not exist`,
      );
    }
    if (step.subAgency) {
      this.validateAgencyRefs(step.subAgency, agentNames, errors);
    }
    for (const child of step.parallelChildren) {
      this.validateStepRefs(child, agentNames, stepNames, errors);
    }
  }

  private collectStepNames(steps: PackageStep[]): Set<string> {
    const names = new Set<string>();
    for (const step of steps) {
      names.add(step.name);
      for (const child of step.parallelChildren) {
        names.add(child.name);
      }
    }
    return names;
  }

  private async resolveExternalRefs(
    agents: PackageAgent[],
    warnings: string[],
  ): Promise<void> {
    for (const agent of agents) {
      if (agent.modelRef) {
        const model = await this.modelRepository.findOne({
          where: { name: agent.modelRef.modelName },
          relations: ['provider'],
        });
        if (!model || model.provider.name !== agent.modelRef.providerName) {
          warnings.push(
            `Agent '${agent.name}' uses model '${agent.modelRef.modelName}' (${agent.modelRef.providerName}) which is not configured locally`,
          );
        }
      }
      for (const toolRef of agent.toolRefs) {
        const tool = await this.toolRepository.findOne({
          where: { name: toolRef.toolName },
        });
        if (!tool) {
          warnings.push(
            `Agent '${agent.name}' references tool '${toolRef.toolName}' which does not exist locally`,
          );
        }
      }
    }
  }
}
