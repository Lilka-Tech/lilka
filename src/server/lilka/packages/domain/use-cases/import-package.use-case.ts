import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import type { LilkaPackage, PackageAgency, PackageStep } from '@/server/lilka/packages/domain/types/package.types';
import { AgencyImporterContract } from '../contracts/agency-importer.contract';
import { AgentImporterContract } from '../contracts/agent-importer.contract';
import { CommandImporterContract } from '../contracts/command-importer.contract';
import { PackageResourceContract } from '../contracts/package-resource.contract';
import { SkillImporterContract } from '../contracts/skill-importer.contract';
import { StepImporterContract } from '../contracts/step-importer.contract';
import type { TransactionContext } from '../contracts/transaction-context.type';
import { PackageValidatorService } from '../services/package-validator.service';

export type PackageImportResult = {
  createdIds: Record<string, string[]>;
  warnings: string[];
};

/**
 * Imports a LilkaPackage atomically. The use case only orchestrates —
 * every write to an upstream module's table goes through one of the
 * importer contracts (skill/agent/command/agency/step). This file
 * therefore has ZERO cross-module `*Entity` imports. See
 * `packages/outbound/adapters/*-importer.adapter.ts` for the concrete
 * persistence code (adapters are outbound and MAY import foreign
 * entities per the module-isolation spec).
 *
 * Transaction boundary: `DataSource.transaction()` opens the scope; the
 * resulting `EntityManager` (typed as `TransactionContext` in the
 * contracts) is threaded to each adapter so all rows land in one commit.
 * A throw at any step triggers automatic rollback.
 */
@Injectable()
export class ImportPackageUseCase {
  constructor(
    @InjectPinoLogger(ImportPackageUseCase.name)
    private readonly logger: PinoLogger,
    private readonly dataSource: DataSource,
    private readonly validator: PackageValidatorService,
    private readonly packagesResource: PackageResourceContract,
    private readonly skillImporter: SkillImporterContract,
    private readonly agentImporter: AgentImporterContract,
    private readonly commandImporter: CommandImporterContract,
    private readonly agencyImporter: AgencyImporterContract,
    private readonly stepImporter: StepImporterContract,
  ) {}

  async execute(pkg: LilkaPackage): Promise<PackageImportResult> {
    this.logger.info(`input=${JSON.stringify({ type: pkg.type })}`);
    try {
      const validation = await this.validator.validate(pkg);
      if (!validation.valid) {
        this.logger.error(`error=Package validation failed: ${validation.errors.join('; ')}`);
        throw new Error(`Package validation failed: ${validation.errors.join('; ')}`);
      }

      const warnings = [...validation.warnings];
      const createdIds: Record<string, string[]> = {
        skills: [],
        agents: [],
        agencies: [],
        commands: [],
      };

      await this.dataSource.transaction(async (manager) => {
        const ctx: TransactionContext = manager;
        const skillIdMap = new Map<string, string>();
        const agentIdMap = new Map<string, string>();

        const allSkills = [...pkg.skills];
        if (pkg.type === 'skill' && pkg.skill) allSkills.push(pkg.skill);

        for (const skill of allSkills) {
          const { id } = await this.skillImporter.importSkill(skill, ctx);
          skillIdMap.set(skill.name, id);
          createdIds.skills.push(id);
        }

        const allAgents = [...pkg.agents];
        if (pkg.type === 'agent' && pkg.agent) allAgents.push(pkg.agent);

        for (const agent of allAgents) {
          const modelId = await this.resolveModelId(agent.modelRef);
          const skillIds = agent.skillRefs.map((ref) => skillIdMap.get(ref)).filter((id): id is string => id !== undefined);
          const { id } = await this.agentImporter.importAgent(agent, ctx, { modelId, skillIds });
          agentIdMap.set(agent.name, id);
          createdIds.agents.push(id);
        }

        for (const command of pkg.commands) {
          const agentId = agentIdMap.get(command.agentRef);
          if (!agentId) throw new Error(`Agent '${command.agentRef}' not found in import map`);
          const { id } = await this.commandImporter.importCommand(command, ctx, { agentId });
          createdIds.commands.push(id);
        }

        if (pkg.type === 'agency' && pkg.agency) {
          const id = await this.importAgencyTree(pkg.agency, agentIdMap, ctx);
          createdIds.agencies.push(id);
        }
      });

      const result = { createdIds, warnings };
      this.logger.info(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  private async resolveModelId(modelRef: { providerName: string; modelName: string } | null | undefined): Promise<string | null> {
    if (!modelRef) return null;
    const model = await this.packagesResource.findModelByNameWithProvider(modelRef.modelName);
    if (model && model.provider.name === modelRef.providerName) return model.id;
    return null;
  }

  private async importAgencyTree(agency: PackageAgency, agentIdMap: Map<string, string>, ctx: TransactionContext): Promise<string> {
    const { id: agencyId } = await this.agencyImporter.importAgency(agency, ctx);
    const stepIdMap = new Map<string, string>();

    for (const step of agency.steps) {
      await this.importStepRecursive(step, agencyId, agentIdMap, stepIdMap, ctx);
    }

    // Second pass: link returnToStep once all rows exist.
    for (const step of agency.steps) {
      const stepId = stepIdMap.get(step.name);
      const returnToRef = step.returnToStepRef;
      if (stepId && returnToRef) {
        const returnToId = stepIdMap.get(returnToRef);
        if (returnToId) await this.stepImporter.linkReturnToStep(stepId, returnToId, ctx);
      }
    }

    return agencyId;
  }

  private async importStepRecursive(
    step: PackageStep,
    agencyId: string,
    agentIdMap: Map<string, string>,
    stepIdMap: Map<string, string>,
    ctx: TransactionContext,
    parentId?: string,
  ): Promise<string> {
    const subAgencyId = step.subAgency ? await this.importAgencyTree(step.subAgency, agentIdMap, ctx) : null;
    const agentId = step.agentRef ? (agentIdMap.get(step.agentRef) ?? null) : null;

    const { id } = await this.stepImporter.importStep(step, ctx, {
      agencyId,
      agentId,
      subAgencyId,
      parentId: parentId ?? null,
    });
    stepIdMap.set(step.name, id);

    for (const child of step.parallelChildren) {
      await this.importStepRecursive(child, agencyId, agentIdMap, stepIdMap, ctx, id);
    }

    return id;
  }
}
