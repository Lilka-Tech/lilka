import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import { modelWithCredential } from '@/server/lilka/models/domain/services/custom-model.service';
import { ProviderClassifier } from '@/server/lilka/providers/domain/services/provider-classifier.service';
import { LocalSecretVaultService } from '@/server/lilka/secrets/domain/services/local-secret-vault.service';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { defaultBaseUrlForProvider } from '@/server/shared/hooks/project-system-one-settings.schema';
import {
  type ExplorationDomain,
  type ExplorationDossier,
  type ExplorationRequest,
  ExplorationRequestSchema,
  type ExplorationStreamEvent,
} from '@/server/shared/types/decision-exploration';
import type { UUID } from '@/server/shared/types/uuid';
import type { ExplorationDecisionModelDescriptor } from '../../domain/contracts/decision-client.contract';
import type { ExplorationPack } from '../../domain/contracts/exploration-pack.contract';
import { McpFacetSourceContract } from '../../domain/contracts/mcp-facet-source.contract';
import { DecisionExplorationEngineService } from '../../domain/services/decision-exploration-engine.service';
import { McpFacetCompilerService } from '../../domain/services/mcp-facet-compiler.service';
import { CodeIntelligenceExplorationPack } from '../../outbound/adapters/packs/code-intelligence-exploration.pack';
import { FilesystemExplorationPack } from '../../outbound/adapters/packs/filesystem-exploration.pack';
import { GitReviewExplorationPack } from '../../outbound/adapters/packs/git-review-exploration.pack';
import { ProjectSystemOneSettingsRepository } from '../../outbound/adapters/project-system-one-settings.repository';

export interface ExplorationRunnerScope {
  readonly workspaceRoot?: string | null;
  readonly projectId?: string | null;
  readonly permittedMcpNames?: readonly string[];
  readonly explicitModel?: ModelEntity | null;
  readonly signal?: AbortSignal;
}

function resolveProviderApiKey(provider: NonNullable<ModelEntity['provider']>): string {
  const direct = provider.apiKey?.trim();
  if (direct) return direct;
  return provider.credentials?.find((c) => c.apiKey?.trim())?.apiKey?.trim() ?? '';
}

function modelEntityToDescriptor(model: ModelEntity): ExplorationDecisionModelDescriptor {
  if (model.interactionKind !== 'choice') {
    throw new Error(`DECISION_EXPLORATION_MODEL_NOT_CHOICE:${model.name}`);
  }
  const provider = model.provider;
  if (!provider?.baseUrl?.trim()) {
    throw new Error(`DECISION_EXPLORATION_MODEL_ENDPOINT_MISSING:${model.name}`);
  }
  return {
    id: model.id,
    name: model.name,
    providerName: provider.name,
    baseUrl: provider.baseUrl.trim(),
    apiKey: resolveProviderApiKey(provider),
    authFields: (provider.authFields ?? []).map((field) => ({
      name: field.name,
      value: field.value,
      target: field.target,
      prefix: field.prefix ?? null,
    })),
    contextWindow: model.contextWindow ?? null,
    wireFormat: 'typesafe-systemone',
  };
}

function providerHasCredential(provider: NonNullable<ModelEntity['provider']>): boolean {
  if (resolveProviderApiKey(provider)) return true;
  return Boolean(provider.authFields?.some((field) => field.value?.trim()));
}

function isPlaceholderUrl(baseUrl: string): boolean {
  return /(?:^|[/.])(?:example\.(?:com|org|net)|placeholder)(?:[/:]|$)/i.test(baseUrl);
}

function isModelConfigured(model: ModelEntity): boolean {
  const provider = model.provider;
  const baseUrl = provider?.baseUrl?.trim();
  if (!provider || !baseUrl || isPlaceholderUrl(baseUrl)) return false;
  if (providerHasCredential(provider)) return true;
  const needsKey = ProviderClassifier.isKnown(provider.name) && ProviderClassifier.needsApiKey(provider.name) && !provider.name.endsWith('-account');
  return !provider.configurationRequired && !needsKey;
}

/**
 * Application orchestrator for Decision-Native Exploration.
 * Resolves the System 1 decision model, assembles authorized read-only packs
 * (local workspace packs + permitted read-only MCP facet packs), and runs the
 * pure System 1 exploration loop without ever invoking System 2 generation.
 */
@Injectable()
export class ExplorationRunnerService {
  constructor(
    private readonly engine: DecisionExplorationEngineService,
    private readonly filesystemPack: FilesystemExplorationPack,
    private readonly codePack: CodeIntelligenceExplorationPack,
    private readonly gitReviewPack: GitReviewExplorationPack,
    private readonly mcpCompiler: McpFacetCompilerService,
    private readonly mcpFacetSource: McpFacetSourceContract,
    @Optional() private readonly modelsRepository?: ModelsRepository,
    @Optional() private readonly projectSettingsRepository?: ProjectSystemOneSettingsRepository,
    @Optional() private readonly secrets?: LocalSecretVaultService,
    @Optional() @InjectRepository(UserSettingsEntity) private readonly userSettingsRepository?: Repository<UserSettingsEntity>,
  ) {}

  async run(rawRequest: ExplorationRequest, scope: ExplorationRunnerScope = {}): Promise<ExplorationDossier> {
    const stream = this.runStream(rawRequest, scope);
    let next = await stream.next();
    while (!next.done) {
      next = await stream.next();
    }
    return next.value;
  }

  async *runStream(rawRequest: ExplorationRequest, scope: ExplorationRunnerScope = {}): AsyncGenerator<ExplorationStreamEvent, ExplorationDossier, unknown> {
    const request = ExplorationRequestSchema.parse(rawRequest);
    const model = await this.resolveDecisionModel(request.modelId, scope);
    const permittedMcpNames = this.resolveEffectiveMcpNames(request.mcpServers, scope.permittedMcpNames);
    const domains = this.resolveActiveDomains(request.domains, Boolean(scope.workspaceRoot?.trim()), permittedMcpNames.length > 0);
    const packs = await this.assemblePacks(domains, permittedMcpNames);

    return yield* this.engine.runStream({
      objective: request.objective,
      focus: request.focus,
      model,
      packs,
      workspaceRoot: scope.workspaceRoot ?? null,
      projectId: scope.projectId ?? null,
      permittedMcpNames,
      hints: request.hints,
      beamWidth: request.beamWidth,
      selectionStrategy: request.selectionStrategy,
      budget: request.budget,
      signal: scope.signal,
    });
  }

  private resolveEffectiveMcpNames(requested?: readonly string[], permitted?: readonly string[]): string[] {
    const allowed = [...new Set((permitted ?? []).map((name) => name.trim()).filter(Boolean))];
    if (!requested || requested.length === 0) return allowed;
    const allowedSet = new Set(allowed.map((name) => name.toLowerCase()));
    return [...new Set(requested.map((name) => name.trim()).filter((name) => allowedSet.has(name.toLowerCase())))];
  }

  private resolveActiveDomains(requested: readonly ExplorationDomain[] | undefined, hasWorkspace: boolean, hasMcps: boolean): ExplorationDomain[] {
    if (requested && requested.length > 0) return [...new Set(requested)];
    const defaults: ExplorationDomain[] = [];
    if (hasWorkspace) defaults.push('filesystem', 'code', 'git_review');
    if (hasMcps) defaults.push('mcp');
    return defaults;
  }

  private async assemblePacks(domains: readonly ExplorationDomain[], permittedMcpNames: readonly string[]): Promise<ExplorationPack[]> {
    const packs: ExplorationPack[] = [];
    if (domains.includes('filesystem')) packs.push(this.filesystemPack);
    if (domains.includes('code')) packs.push(this.codePack);
    if (domains.includes('git_review')) packs.push(this.gitReviewPack);
    if (domains.includes('mcp') && permittedMcpNames.length > 0) {
      const descriptors = await this.mcpFacetSource.listPermittedTools(permittedMcpNames).catch(() => []);
      if (descriptors.length > 0) {
        packs.push(this.mcpCompiler.buildPack(this.mcpFacetSource, descriptors));
      }
    }
    return packs;
  }

  private async resolveRequestedModel(requestedModelId: string): Promise<ExplorationDecisionModelDescriptor> {
    if (!this.modelsRepository) throw new Error(`DECISION_EXPLORATION_MODEL_NOT_FOUND:${requestedModelId}`);
    const found = (await this.modelsRepository.findById(requestedModelId)) ?? (await this.modelsRepository.findByNameWithProvider(requestedModelId));
    if (!found) throw new Error(`DECISION_EXPLORATION_MODEL_NOT_FOUND:${requestedModelId}`);
    if (!isModelConfigured(found)) throw new Error(`DECISION_EXPLORATION_MODEL_NOT_CONFIGURED:${found.name}`);
    return modelEntityToDescriptor(found);
  }

  private buildProjectModelDescriptor(
    settings: { readonly model: string; readonly provider: Parameters<typeof defaultBaseUrlForProvider>[0]; readonly baseUrl?: string },
    apiKey: string,
  ): ExplorationDecisionModelDescriptor {
    return {
      id: `project-systemone:${settings.model}`,
      name: settings.model,
      providerName: settings.provider,
      baseUrl: settings.baseUrl?.trim() || defaultBaseUrlForProvider(settings.provider),
      apiKey,
      wireFormat: settings.provider === 'openai-decisions' ? 'openai-decisions' : 'typesafe-systemone',
    };
  }

  private async resolveProjectSystemOneModel(projectId: string): Promise<ExplorationDecisionModelDescriptor | null> {
    if (!this.projectSettingsRepository || !this.secrets) return null;
    const settings = await this.projectSettingsRepository.findSettingsByProjectId(projectId as UUID);
    if (!settings?.enabled) return null;
    const principalId = await this.secrets.resolvePrincipalId();
    const apiKey = (await this.secrets.resolveUserProjectByName(principalId, projectId, settings.secretName))?.trim() ?? '';
    if (!apiKey && settings.provider !== 'openai-compat') return null;
    return this.buildProjectModelDescriptor(settings, apiKey);
  }

  private async resolveConsoleDefaultDecisionModel(): Promise<ExplorationDecisionModelDescriptor | null> {
    if (!this.userSettingsRepository || !this.modelsRepository) return null;
    const settings = (await this.userSettingsRepository.find({ take: 1 }))[0];
    const binding = settings?.defaultCapabilityModels?.decisions;
    if (!binding?.modelId) return null;
    const found = await this.modelsRepository.findById(binding.modelId);
    if (!found || found.interactionKind !== 'choice') return null;
    let candidate = found;
    if (binding.credentialId) {
      try {
        candidate = modelWithCredential(found, binding.credentialId);
      } catch {
        return null;
      }
    }
    return isModelConfigured(candidate) ? modelEntityToDescriptor(candidate) : null;
  }

  private async resolveCatalogChoiceModel(): Promise<ExplorationDecisionModelDescriptor | null> {
    if (!this.modelsRepository) return null;
    const allModels = await this.modelsRepository.findAll();
    const configuredChoice = allModels.find((model) => model.interactionKind === 'choice' && isModelConfigured(model));
    return configuredChoice ? modelEntityToDescriptor(configuredChoice) : null;
  }

  async canResolveDecisionModel(scope: ExplorationRunnerScope = {}): Promise<ExplorationDecisionModelDescriptor | null> {
    try {
      return await this.resolveDecisionModel(undefined, scope);
    } catch {
      return null;
    }
  }

  private async resolveDecisionModel(requestedModelId: string | undefined, scope: ExplorationRunnerScope): Promise<ExplorationDecisionModelDescriptor> {
    if (scope.explicitModel) return modelEntityToDescriptor(scope.explicitModel);
    if (requestedModelId) return this.resolveRequestedModel(requestedModelId);
    const fromConsoleDefault = await this.resolveConsoleDefaultDecisionModel();
    if (fromConsoleDefault) return fromConsoleDefault;
    if (scope.projectId) {
      const fromProject = await this.resolveProjectSystemOneModel(scope.projectId);
      if (fromProject) return fromProject;
    }
    const fromCatalog = await this.resolveCatalogChoiceModel();
    if (fromCatalog) return fromCatalog;
    throw new Error(
      'DECISION_EXPLORATION_MODEL_UNAVAILABLE: No configured System 1 decision model (interactionKind="choice", e.g. jev-latest) was found. Configure a TypeSafe/JEV model or project System One connection first.',
    );
  }
}
