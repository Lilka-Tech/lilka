import { createHash } from 'node:crypto';
import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { IsNull, type Repository } from 'typeorm';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import { normalizeAgentIoProfile } from '@/server/lilka/agents/domain/services/agent-io-profile.policy';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { MarketplaceInstallationEntity } from '@/server/lilka/marketplace-catalog/domain/marketplace-installation.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { QueryModelsUseCase } from '@/server/lilka/models/domain/use-cases/query-models.use-case';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { resolveUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
import { StepRepository } from '@/server/lilka/steps/domain/repositories/step.repository';
import { AgencyFinalStepService } from '@/server/lilka/steps/domain/services/agency-final-step.service';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { UpdateStepUseCase } from '@/server/lilka/steps/domain/use-cases/update-step.use-case';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import type { StepKind } from '@/server/shared/constants/step-kind.constants';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { OutputFormat } from '@/server/shared/enums/system/output-format.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { type AgentIoProfile, AgentIoProfileSchema, OutputContractRefSchema } from '@/server/shared/specialized-agents/agent-io-profile.schema';
import type { ExecutionBackendEntry } from '@/server/shared/types/execution-sequence';
import { CreateAgencyUseCase } from './create-agency.use-case';
import { normalizeMarketplaceAgencyPackage } from './normalize-marketplace-agency-package';

type MarketplacePackageAgent = {
  name: string;
  description?: string;
  systemPrompt?: string | null;
  temperature?: number | null;
  topP?: number | null;
  presencePenalty?: number | null;
  frequencyPenalty?: number | null;
  ioProfile?: unknown;
  executionSequence?: ExecutionBackendEntry[];
  /** Ignored — System One decision graphs were removed from the runtime. */
  decisionGraph?: unknown;
  // Decision Card v2 (Phase E) — legacy marketplace metadata from the removed Workshop Engine.
  // Never carried a graph (only name/description/revision), so nothing is materialized from it.
  // Accepted-but-ignored for backward compatibility with already-published packages.
  decisionEngine?: { name: string; description: string; revision: number };
  modelPolicy?: {
    requirements?: {
      supportsTools?: boolean;
      supportsStreaming?: boolean;
      minimumContextWindow?: number;
      interactionKind?: 'choice' | 'generative';
      executionKinds?: string[];
      outputContract?: { id: string; version: number };
    };
    preferences?: Array<{ family: string }>;
  };
  toolRefs?: string[];
};

type MarketplacePackageStep = {
  name: string;
  description?: string | null;
  maxRetries?: number;
  numberOfReexecutions?: number | null;
  stepKind?: StepKind;
  nextStepRefs?: string[];
  returnToStepRef?: string | null;
  parentRef?: string | null;
  agentRef?: string | null;
  subAgency?: unknown;
  parallelChildren?: MarketplacePackageStep[];
};

type MarketplacePackageAgency = {
  name: string;
  description?: string;
  outputFormat?: string;
  entryStepRef?: string | null;
  steps?: MarketplacePackageStep[];
};

type MarketplacePackage = {
  manifestVersion?: string;
  semver?: string;
  type?: string;
  entrypoint?: { kind?: string; name?: string };
  agent?: MarketplacePackageAgent;
  agency?: MarketplacePackageAgency;
  agents?: MarketplacePackageAgent[];
};

export type ImportMarketplacePackageInput = {
  packageJson: Record<string, unknown>;
  source?: { catalog: 'public' | 'paid'; catalogId: string; version: string; digest: string };
  projectId: string;
};

export type ImportMarketplacePackageOutput = {
  success: boolean;
  type: 'agent' | 'agency';
  agentId?: string;
  agencyId?: string;
  agentIds: string[];
  projectId?: string;
};

@Injectable()
export class ImportMarketplacePackageUseCase {
  constructor(
    @InjectPinoLogger(ImportMarketplacePackageUseCase.name)
    private readonly logger: PinoLogger,
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly queryModelsUseCase: QueryModelsUseCase,
    private readonly createAgentUseCase: CreateAgentUseCase,
    private readonly createAgencyUseCase: CreateAgencyUseCase,
    private readonly createStepUseCase: CreateStepUseCase,
    private readonly updateStepUseCase: UpdateStepUseCase,
    private readonly agencyFinalStepService: AgencyFinalStepService,
    @Optional()
    @InjectRepository(ToolEntity)
    private readonly tools?: Repository<ToolEntity>,
    @Optional() private readonly agencyRepository?: AgencyRepository,
    @Optional() private readonly projectRepository?: ProjectRepository,
    @Optional() private readonly updateAgentUseCase?: UpdateAgentUseCase,
    @Optional() private readonly stepRepository?: StepRepository,
    @Optional() @InjectRepository(MarketplaceInstallationEntity) private readonly installations?: Repository<MarketplaceInstallationEntity>,
  ) {}

  private readonly pendingImports = new Map<string, Promise<unknown>>();

  async execute(input: ImportMarketplacePackageInput): Promise<ImportMarketplacePackageOutput> {
    const key = JSON.stringify([input.projectId, input.source?.catalog, input.source?.catalogId]);
    const previous = this.pendingImports.get(key) ?? Promise.resolve();
    const pending = previous.catch(() => undefined).then(() => this.importPackage(input));
    this.pendingImports.set(key, pending);
    try {
      return await pending;
    } finally {
      if (this.pendingImports.get(key) === pending) this.pendingImports.delete(key);
    }
  }

  private async importPackage(input: ImportMarketplacePackageInput): Promise<ImportMarketplacePackageOutput> {
    const projectId = input.projectId?.trim();
    if (!projectId) throw new BadRequestException('projectId is required to import marketplace resources into a project workspace.');
    const project = await this.projectRepository?.findById(projectId);
    if (!project) throw new BadRequestException(`Project not found: ${projectId}`);

    const normalized = normalizeMarketplaceAgencyPackage(input.packageJson);
    const pkg = parseMarketplacePackage(normalized.packageJson);
    // Validate the package before any agent creation or update can persist.
    if (pkg.type === 'agency') {
      const agencyDef = pkg.agency;
      if (!agencyDef?.name?.trim()) throw new BadRequestException('Pacote de agência inválido: nome ausente.');
      if (this.containsLegacyOrder(agencyDef.steps ?? []))
        throw new BadRequestException('Pacote de agência v0 inválido: "order" não é mais aceito; use entryStepRef e nextStepRefs.');

      this.validateAgencyGraph(agencyDef);
    }
    const source = input.source;
    if (source && !this.installations) throw new BadRequestException('Marketplace installation storage is unavailable.');
    const installation = source
      ? await this.installations!.findOneBy({
          catalog: source.catalog,
          catalogId: source.catalogId,
          artifactType: pkg.type as 'agent' | 'agency',
          projectScope: projectId,
        })
      : null;
    const priorTarget = installation?.target ?? {};
    const packageHash = createHash('sha256').update(JSON.stringify(input.packageJson)).digest('hex');
    const digest = source?.digest.replace(/^sha256:/, '');
    if (
      installation &&
      installation.version === source?.version &&
      (installation.digest !== digest || (priorTarget.packageHash && priorTarget.packageHash !== packageHash))
    ) {
      throw new BadRequestException('This marketplace version changed content. Publish a new version before updating.');
    }
    const projectAgents = (await this.queryAgentsUseCase.execute()).filter((agent) => agent.scopeProjectId === projectId);
    const projectAgencies = (await this.agencyRepository?.findByProjectId(projectId as never)) ?? [];
    const priorAgents = typeof priorTarget.agentsByName === 'object' && priorTarget.agentsByName ? (priorTarget.agentsByName as Record<string, string>) : {};
    const targetExists =
      pkg.type === 'agent'
        ? projectAgents.some((agent) => agent.id === priorTarget.agentId)
        : projectAgencies.some((agency) => agency.id === priorTarget.agencyId);
    if (
      installation &&
      installation.version === source?.version &&
      targetExists &&
      Object.values(priorAgents).every((id) => projectAgents.some((agent) => agent.id === id))
    ) {
      return {
        success: true,
        type: pkg.type as 'agent' | 'agency',
        ...(pkg.type === 'agent' ? { agentId: priorTarget.agentId as string } : { agencyId: priorTarget.agencyId as string }),
        agentIds: Object.values(priorAgents),
        projectId,
      };
    }
    const saveInstallation = async (target: Record<string, unknown>) => {
      if (!source) return;
      await this.installations!.save(
        this.installations!.create({
          ...(installation ?? {}),
          catalog: source.catalog,
          catalogId: source.catalogId,
          artifactType: pkg.type as 'agent' | 'agency',
          version: source.version,
          digest: digest!,
          projectScope: projectId,
          target: { ...target, agentsByName: Object.fromEntries(agentIdsByName), packageHash },
        }),
      );
    };
    const agentIdsByName = new Map<string, string>();
    const localModels = await this.queryModelsUseCase.execute();

    const agentDefs = collectAgentDefinitions(pkg);
    // Resolve all deterministic dependencies before the first resource write.
    const agentNames = new Set(agentDefs.map((agent) => agent.name));
    if (agentDefs.some((agent) => !agent.name.trim())) throw new BadRequestException('Marketplace agent name is required.');
    if (new Set(agentDefs.map((agent) => agent.name.trim())).size !== agentDefs.length) throw new BadRequestException('Duplicate marketplace agent names.');
    for (const agent of agentDefs) {
      this.parseAgentIoProfile(agent);
      await this.resolveToolPermissions(agent.toolRefs ?? [], projectId);
      this.resolveModelBinding(agent.modelPolicy, localModels);
    }
    if (pkg.type === 'agent') {
      const entry = pkg.entrypoint?.name ?? pkg.agent?.name ?? agentDefs[0]?.name;
      if (!entry || !agentNames.has(entry)) throw new BadRequestException('Marketplace agent entrypoint was not found.');
    }
    for (const step of (pkg.agency?.steps ?? []).flatMap((step) => [step, ...(step.parallelChildren ?? [])])) {
      if (step.agentRef && !agentNames.has(step.agentRef)) throw new BadRequestException(`Agent reference was not found: ${step.agentRef}`);
    }
    for (const agentDef of agentDefs) {
      const agentId = await this.ensureAgent(agentDef, localModels, projectId, project.name, priorAgents[agentDef.name]);
      agentIdsByName.set(agentDef.name, agentId);
    }

    if (pkg.type === 'agent') {
      const entryName = pkg.entrypoint?.name ?? pkg.agent?.name ?? agentDefs[0]?.name;
      const agentId = entryName ? agentIdsByName.get(entryName) : undefined;
      if (!agentId) throw new BadRequestException('Pacote de agente inválido: entrypoint não encontrado.');
      await saveInstallation({ agentId });
      this.logger.info(`Imported marketplace agent id=${agentId}`);
      return {
        success: true,
        type: 'agent',
        agentId,
        agentIds: [...agentIdsByName.values()],
        projectId,
      };
    }

    if (pkg.type === 'agency') {
      const agencyDef = pkg.agency!;
      const existingAgency = projectAgencies.find((candidate) => candidate.id === priorTarget.agencyId);
      const agencyName = resolveUniqueResourceName(agencyDef.name.trim(), existingAgency ? [] : projectAgencies, {
        projectName: project.name,
      });
      const agencyDescription = agencyDef.description?.trim() || `Agência importada do marketplace: ${agencyName}`;
      const agency = existingAgency
        ? await this.agencyRepository!.update(existingAgency.id, {
            description: agencyDescription,
            outputFormat: normalizeOutputFormat(agencyDef.outputFormat),
          })
        : await this.createAgencyUseCase.execute({
            name: agencyName,
            description: agencyDescription,
            outputFormat: normalizeOutputFormat(agencyDef.outputFormat),
            projectId: projectId as never,
          });

      const persistedSteps = this.stepRepository ? await this.stepRepository.findByAgency(agency.id) : [];
      const persistedByName = new Map(persistedSteps.map((step) => [step.name, step]));
      const retainedStepIds = new Set<string>();
      const stepIdsByName = new Map<string, string>();
      const steps = [...(agencyDef.steps ?? [])];
      const terminalSteps = await this.agencyFinalStepService.ensureTerminalSteps(agency.id);
      for (const stepDef of steps) {
        const terminalKind = this.agencyFinalStepService.classifyTerminalStep({
          name: stepDef.name,
          stepKind: stepDef.stepKind ?? 'normal',
        });
        if (terminalKind) {
          const terminalId = terminalKind === 'final' ? terminalSteps.finalStep.id : terminalSteps.failStep.id;
          stepIdsByName.set(stepDef.name, terminalId);
          retainedStepIds.add(terminalId);
          continue;
        }
        const agentId = stepDef.agentRef ? agentIdsByName.get(stepDef.agentRef) : undefined;
        const priorStep = persistedByName.get(stepDef.name);
        const step = priorStep
          ? ((await this.updateStepUseCase.execute({
              id: priorStep.id,
              name: stepDef.name,
              description: stepDef.description ?? undefined,
              agentId: agentId ?? null,
              maxRetries: stepDef.maxRetries ?? 3,
              numberOfReexecutions: stepDef.numberOfReexecutions ?? undefined,
              stepKind: stepDef.stepKind,
            })) ?? priorStep)
          : await this.createStepUseCase.execute({
              agencyId: agency.id,
              name: stepDef.name,
              description: stepDef.description ?? undefined,
              agentId,
              maxRetries: stepDef.maxRetries ?? 3,
              numberOfReexecutions: stepDef.numberOfReexecutions ?? undefined,
              stepKind: stepDef.stepKind,
            });
        stepIdsByName.set(stepDef.name, step.id);
        retainedStepIds.add(step.id);

        for (const child of stepDef.parallelChildren ?? []) {
          const childAgentId = child.agentRef ? agentIdsByName.get(child.agentRef) : undefined;
          const priorChild = persistedByName.get(child.name);
          const childStep = priorChild
            ? ((await this.updateStepUseCase.execute({
                id: priorChild.id,
                name: child.name,
                description: child.description ?? undefined,
                agentId: childAgentId ?? null,
                parentId: step.id,
                maxRetries: child.maxRetries ?? 3,
                numberOfReexecutions: child.numberOfReexecutions ?? undefined,
                stepKind: child.stepKind,
              })) ?? priorChild)
            : await this.createStepUseCase.execute({
                agencyId: agency.id,
                name: child.name,
                description: child.description ?? undefined,
                agentId: childAgentId,
                parentId: step.id,
                maxRetries: child.maxRetries ?? 3,
                numberOfReexecutions: child.numberOfReexecutions ?? undefined,
                stepKind: child.stepKind,
              });
          stepIdsByName.set(child.name, childStep.id);
          retainedStepIds.add(childStep.id);
        }
      }

      const entryStepId = agencyDef.entryStepRef ? stepIdsByName.get(agencyDef.entryStepRef) : undefined;
      if (agencyDef.entryStepRef && !entryStepId) throw new BadRequestException(`Entrada da agência não encontrada: ${agencyDef.entryStepRef}`);
      if (entryStepId) await this.agencyRepository?.update(agency.id, { entryStepId });

      for (const stepDef of steps) {
        const stepId = stepIdsByName.get(stepDef.name);
        if (!stepId) continue;

        const updates: {
          id: string;
          parentId?: string | null;
          allowedNextStepIds?: string[];
        } =
          existingAgency && !this.agencyFinalStepService.classifyTerminalStep(stepDef)
            ? { id: stepId, parentId: null, allowedNextStepIds: [] }
            : { id: stepId };
        if (stepDef.parentRef) {
          const parentId = stepIdsByName.get(stepDef.parentRef);
          if (parentId) updates.parentId = parentId;
        }
        const nextStepRefs = stepDef.nextStepRefs ?? (stepDef.returnToStepRef ? [stepDef.returnToStepRef] : []);
        if (nextStepRefs.length > 0) {
          const nextStepIds = nextStepRefs.map((stepRef) => stepIdsByName.get(stepRef)).filter((stepId): stepId is string => Boolean(stepId));
          if (nextStepIds.length > 0) updates.allowedNextStepIds = [...new Set(nextStepIds)];
        }
        if (stepDef.returnToStepRef && updates.allowedNextStepIds === undefined) {
          const returnStepId = stepIdsByName.get(stepDef.returnToStepRef);
          if (returnStepId) updates.allowedNextStepIds = [returnStepId];
        }
        if (updates.parentId !== undefined || updates.allowedNextStepIds !== undefined) {
          await this.updateStepUseCase.execute(updates);
        }
      }

      if (this.stepRepository && existingAgency) {
        await this.stepRepository.runInTransaction(async (repository) => {
          const current = await repository.findByAgency(agency.id);
          for (const stale of current) {
            if (!retainedStepIds.has(stale.id) && !this.agencyFinalStepService.classifyTerminalStep(stale)) await repository.delete(stale.id);
          }
        });
      }

      await saveInstallation({ agencyId: agency.id });
      this.logger.info(`Imported marketplace agency id=${agency.id}`);
      return {
        success: true,
        type: 'agency',
        ...(normalized.migration ? { migration: normalized.migration } : {}),
        agencyId: agency.id,
        agentIds: [...agentIdsByName.values()],
        projectId,
      };
    }

    throw new BadRequestException(`Tipo de pacote não suportado: ${pkg.type ?? 'desconhecido'}`);
  }

  private containsLegacyOrder(steps: MarketplacePackageStep[]): boolean {
    return steps.some((step) => Object.hasOwn(step, 'order') || this.containsLegacyOrder(step.parallelChildren ?? []));
  }

  private validateAgencyGraph(agency: MarketplacePackageAgency): void {
    const flattened = (agency.steps ?? []).flatMap((step) => [step, ...(step.parallelChildren ?? [])]);
    const names = new Set(flattened.map((step) => step.name));
    if (names.size !== flattened.length || flattened.some((step) => !step.name?.trim()))
      throw new BadRequestException('Agency step names must be present and unique.');
    if (agency.entryStepRef && !names.has(agency.entryStepRef)) throw new BadRequestException(`Entrada da agência não encontrada: ${agency.entryStepRef}`);
    for (const step of flattened) {
      for (const ref of [...(step.nextStepRefs ?? []), ...(step.returnToStepRef ? [step.returnToStepRef] : []), ...(step.parentRef ? [step.parentRef] : [])]) {
        if (!names.has(ref)) throw new BadRequestException(`Referência de step não encontrada: ${step.name} -> ${ref}`);
      }
    }
  }

  private async ensureAgent(
    agentDef: MarketplacePackageAgent,
    localModels: ModelEntity[],
    projectId: string,
    projectName: string,
    installedId?: string,
  ): Promise<string> {
    const name = agentDef.name.trim();
    if (!name) throw new BadRequestException('Pacote inválido: agente sem nome.');
    const ioProfile = this.parseAgentIoProfile(agentDef);
    const projectAgents = (await this.queryAgentsUseCase.execute()).filter((agent) => agent.scopeProjectId === projectId);
    const matched = projectAgents.find((agent) => agent.id === installedId);
    if (matched) {
      if (!this.updateAgentUseCase) return matched.id;
      const toolCallPermissions = await this.resolveToolPermissions(agentDef.toolRefs ?? [], projectId);
      await this.updateAgentUseCase.execute(matched.id, {
        description: agentDef.description?.trim() || matched.description,
        systemPrompt: agentDef.systemPrompt ?? null,
        temperature: agentDef.temperature ?? null,
        topP: agentDef.topP ?? null,
        presencePenalty: agentDef.presencePenalty ?? null,
        frequencyPenalty: agentDef.frequencyPenalty ?? 0,
        ...(ioProfile !== undefined ? { ioProfile } : {}),
        ...(agentDef.executionSequence ? { executionSequence: agentDef.executionSequence } : {}),
        ...this.resolveModelBinding(agentDef.modelPolicy, localModels),
        toolCallPermissions,
      });
      return matched.id;
    }

    const uniqueName = resolveUniqueResourceName(name, projectAgents, { projectName });
    const toolCallPermissions = await this.resolveToolPermissions(agentDef.toolRefs ?? [], projectId);
    const created = await this.createAgentUseCase.execute({
      type: AgentType.INTERNAL,
      name: uniqueName,
      description: agentDef.description?.trim() || `Agente importado do marketplace: ${uniqueName}`,
      systemPrompt: agentDef.systemPrompt ?? null,
      temperature: agentDef.temperature ?? null,
      topP: agentDef.topP ?? null,
      presencePenalty: agentDef.presencePenalty ?? null,
      frequencyPenalty: agentDef.frequencyPenalty ?? 0,
      scopeType: AgentScopeType.PROJECT,
      scopeProjectId: projectId as never,
      ...(ioProfile !== undefined ? { ioProfile } : {}),
      ...(agentDef.executionSequence?.length ? { executionSequence: agentDef.executionSequence } : {}),
      ...this.resolveModelBinding(agentDef.modelPolicy, localModels),
      ...(toolCallPermissions.length ? { toolCallPermissions } : {}),
    });
    return created.id;
  }

  private parseAgentIoProfile(agentDef: MarketplacePackageAgent): AgentIoProfile | null | undefined {
    const policyContractRaw = agentDef.modelPolicy?.requirements?.outputContract;
    let policyContract: { id: string; version: number } | undefined;
    if (policyContractRaw !== undefined) {
      const parsedContract = OutputContractRefSchema.safeParse(policyContractRaw);
      if (!parsedContract.success) {
        throw new BadRequestException('Marketplace agent modelPolicy.requirements.outputContract is invalid.');
      }
      policyContract = parsedContract.data;
    }
    if (agentDef.ioProfile === undefined || agentDef.ioProfile === null) {
      return agentDef.ioProfile;
    }
    const parsedProfile = AgentIoProfileSchema.safeParse(agentDef.ioProfile);
    if (!parsedProfile.success) {
      throw new BadRequestException(
        `Marketplace agent ioProfile is invalid: ${parsedProfile.error.issues.map((issue) => issue.message).join('; ')}`,
      );
    }
    const normalized = normalizeAgentIoProfile(parsedProfile.data);
    if (
      normalized?.outputContract &&
      policyContract &&
      (normalized.outputContract.id !== policyContract.id || normalized.outputContract.version !== policyContract.version)
    ) {
      throw new BadRequestException('Marketplace agent modelPolicy.requirements.outputContract does not match ioProfile.outputContract.');
    }
    return normalized;
  }

  private async resolveToolPermissions(toolRefs: string[], projectId: string) {
    if (toolRefs.length === 0) return [];
    if (!this.tools) throw new BadRequestException('Este pacote requer tools, mas o catálogo de tools local não está disponível.');
    const uniqueNames = [...new Set(toolRefs.map((name) => name.trim()).filter(Boolean))];
    const resolved = await Promise.all(
      uniqueNames.map(async (name) => {
        const projectTool = await this.tools?.findOne({ where: { name, projectId } });
        if (projectTool) return projectTool;
        return this.tools?.findOne({ where: { name, projectId: IsNull() } });
      }),
    );
    const missing = uniqueNames.filter((_, index) => !resolved[index]);
    if (missing.length > 0) throw new BadRequestException(`Tools requeridas pelo pacote não estão disponíveis: ${missing.join(', ')}`);
    return resolved.map((tool) => ({
      kind: ToolCallPermissionKind.TOOL,
      toolId: tool?.id,
    }));
  }
  /** Marketplace policies describe capability and preference, never a local provider or model ID. */
  private resolveModelBinding(
    policy: MarketplacePackageAgent['modelPolicy'],
    models: ModelEntity[],
  ): { modelId?: string; fallbackModelIds?: string[] } {
    if (!policy) return {};
    const requirements = policy?.requirements ?? {};
    const compatible = models.filter(
      (model) =>
        model.interactionKind !== 'choice' &&
        (!requirements.interactionKind || model.interactionKind === requirements.interactionKind) &&
        (!requirements.supportsTools || model.supportsTools) &&
        (!requirements.supportsStreaming || model.supportsStreaming) &&
        (!requirements.minimumContextWindow || (model.contextWindow ?? 0) >= requirements.minimumContextWindow),
    );
    const ranked = (policy?.preferences ?? [])
      .flatMap((preference) => compatible.filter((model) => model.name.toLowerCase().includes(preference.family.toLowerCase().replace(/-/g, ' '))))
      .filter((model, index, all) => all.findIndex((candidate) => candidate.id === model.id) === index);
    const primary = ranked[0] ?? compatible[0];
    return primary
      ? {
          modelId: primary.id,
          fallbackModelIds: ranked.slice(1).map((model) => model.id),
        }
      : {};
  }
}

function parseMarketplacePackage(value: Record<string, unknown>): MarketplacePackage {
  if (!value || typeof value !== 'object') throw new BadRequestException('Pacote inválido.');
  const type = typeof value.type === 'string' ? value.type : undefined;
  if (type !== 'agent' && type !== 'agency') {
    throw new BadRequestException('Somente pacotes de agente ou agência podem ser importados por este endpoint.');
  }
  return value as MarketplacePackage;
}

function collectAgentDefinitions(pkg: MarketplacePackage): MarketplacePackageAgent[] {
  const agents = Array.isArray(pkg.agents) ? pkg.agents.filter(isPackageAgent) : [];
  if (pkg.agent && isPackageAgent(pkg.agent)) {
    const byName = new Map(agents.map((agent) => [agent.name, agent]));
    byName.set(pkg.agent.name, pkg.agent);
    return [...byName.values()];
  }
  return agents;
}

function isPackageAgent(value: unknown): value is MarketplacePackageAgent {
  return Boolean(value && typeof value === 'object' && typeof (value as MarketplacePackageAgent).name === 'string');
}

function normalizeOutputFormat(value: string | undefined): OutputFormat {
  if (value === OutputFormat.TXT || value === OutputFormat.JSON) return value;
  return OutputFormat.MD;
}
