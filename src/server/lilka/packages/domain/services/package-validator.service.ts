import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { LilkaPackage, PackageAgency, PackageAgent, PackageStep } from '@/server/lilka/packages/domain/types/package.types';
import { PackageResourceContract } from '../contracts/package-resource.contract';

export type PackageValidationResult = {
  valid: boolean;
  compatible: boolean;
  errors: string[];
  warnings: string[];
};

@Injectable()
export class PackageValidatorService {
  constructor(
    @InjectPinoLogger(PackageValidatorService.name)
    private readonly logger: PinoLogger,
    private readonly packagesResource: PackageResourceContract,
  ) {}

  async validate(pkg: LilkaPackage): Promise<PackageValidationResult> {
    this.logger.info(`input=pkg.type="${pkg.type}", agents=${pkg.agents.length}, skills=${pkg.skills.length}`);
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

    let result: PackageValidationResult;
    if (errors.length > 0) {
      result = { valid: false, compatible: false, errors, warnings };
    } else {
      await this.resolveExternalRefs(allAgents, warnings);
      result = {
        valid: true,
        compatible: warnings.length === 0,
        errors,
        warnings,
      };
    }
    this.logger.info(`completed`);
    return result;
  }

  private validateAgentRefs(agent: PackageAgent, skillNames: Set<string>, errors: string[]): void {
    for (const skillRef of agent.skillRefs) {
      if (!skillNames.has(skillRef)) {
        errors.push(`Agent '${agent.name}' references skill '${skillRef}' which is not included in the package`);
      }
    }
  }

  private validateAgencyRefs(agency: PackageAgency, agentNames: Set<string>, errors: string[]): void {
    const stepNames = this.collectStepNames(agency.steps);
    for (const step of agency.steps) {
      this.validateStepRefs(step, agentNames, stepNames, errors);
    }
  }

  private validateStepRefs(step: PackageStep, agentNames: Set<string>, stepNames: Set<string>, errors: string[]): void {
    if (step.agentRef && !agentNames.has(step.agentRef)) {
      errors.push(`Step '${step.name}' references agent '${step.agentRef}' which is not included in the package`);
    }
    if (step.returnToStepRef && !stepNames.has(step.returnToStepRef)) {
      errors.push(`Step '${step.name}' references returnToStep '${step.returnToStepRef}' which does not exist`);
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

  private async resolveExternalRefs(agents: PackageAgent[], warnings: string[]): Promise<void> {
    for (const agent of agents) {
      if (agent.modelRef) {
        const model = await this.packagesResource.findModelByNameWithProvider(agent.modelRef.modelName);
        if (!model || model.provider.name !== agent.modelRef.providerName) {
          warnings.push(`Agent '${agent.name}' uses model '${agent.modelRef.modelName}' (${agent.modelRef.providerName}) which is not configured locally`);
        }
      }
      for (const toolRef of agent.toolRefs) {
        const tool = await this.packagesResource.findToolByName(toolRef.toolName);
        if (!tool) {
          warnings.push(`Agent '${agent.name}' references tool '${toolRef.toolName}' which does not exist locally`);
        }
      }
    }
  }
}
