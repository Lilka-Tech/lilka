import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { modelWithCredential } from '@/server/lilka/models/domain/services/custom-model.helpers';
import { OAuthConnectionEntity } from '@/server/lilka/oauth-connections/domain/entities/oauth-connection.entity';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { routerModelEntries } from '@/server/shared/types/custom-model-router';
import type { ResolvedExecutionEntry } from '@/server/shared/types/execution-sequence';
import type { ExecutionTargetRef } from '@/server/shared/types/execution-target.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { EngineTransitionDescriptor } from './conversation-engine-transition.policy';

export type ResolvedExecutionTarget = {
  target: ExecutionTargetRef;
  entries: ResolvedExecutionEntry[];
  acpOptionsPatch?: Record<string, unknown>;
  descriptor: EngineTransitionDescriptor;
  harnessLabel: string;
  modelLabel: string;
  displayLabel: string;
  targetAgent?: AgentEntity | null;
};

export type AvailableExecutionTargetSummary = {
  ref: ExecutionTargetRef;
  kind: 'agent' | 'harness-model' | 'model';
  mentionToken: string;
  harnessLabel: string;
  modelLabel: string;
  displayLabel: string;
  description?: string;
};

type AgentModelChoice = {
  model: ModelEntity;
  credentialId?: UUID;
  slug: string;
};

/**
 * Resolves any `ExecutionTargetRef` (`model` + `credentialId`, `acp` + `modelSlug`,
 * or `agent` + `modelSlug`) into concrete runtime execution entries and lists all
 * available agents and their selectable models (`@agente` and `@agente:modelo`)
 * uniformly for both Lilka native agents (primary + fallback/custom-model chain)
 * and ACP / `ACP_DIRECT` agents (discovered ACP models).
 */
@Injectable()
export class ExecutionTargetResolverService {
  constructor(@Optional() @InjectDataSource() private readonly dataSource?: DataSource) {}

  async resolve(target: ExecutionTargetRef): Promise<ResolvedExecutionTarget> {
    if (!this.dataSource?.isInitialized) {
      throw new BadRequestException('DataSource indisponível para resolver destino de execução.');
    }

    if (target.kind === 'model') {
      const model = await this.dataSource.getRepository(ModelEntity).findOne({
        where: { id: target.modelId },
        relations: { provider: true },
      });
      if (!model || !model.provider) {
        throw new BadRequestException(`Modelo "${target.modelId}" não encontrado.`);
      }
      const bound = target.credentialId ? modelWithCredential(model, target.credentialId) : model;
      const accountLabel = await this.resolveCredentialLabel(model.provider.name, target.credentialId ?? undefined, model.provider.credentials);
      const harnessLabel = accountLabel ? `${model.provider.name} (${accountLabel})` : model.provider.name;
      return {
        target,
        entries: [{ type: 'model', id: bound.id, entity: bound }],
        descriptor: {
          kind: 'model',
          modelId: bound.id,
          providerName: bound.provider.name,
          credentialId: target.credentialId ?? null,
          label: `${harnessLabel}:${bound.name}`,
          available: !bound.provider.configurationRequired,
        },
        harnessLabel,
        modelLabel: bound.name,
        displayLabel: `${harnessLabel}:${bound.name}`,
      };
    }

    if (target.kind === 'acp') {
      const acp = await this.dataSource.getRepository(AcpProviderEntity).findOne({ where: { id: target.acpProviderId } });
      if (!acp) {
        throw new BadRequestException(`Harness ACP "${target.acpProviderId}" não encontrado.`);
      }
      const requestedModelSlug = target.modelSlug;
      const matchedModel = requestedModelSlug
        ? acp.discoveredModels?.find(
            (item) =>
              item.slug.toLowerCase() === requestedModelSlug.toLowerCase() ||
              item.name.toLowerCase() === requestedModelSlug.toLowerCase() ||
              toModelMentionSlug(item.slug) === toModelMentionSlug(requestedModelSlug),
          )
        : undefined;
      const modelOptionId = matchedModel?.optionId ?? 'model';
      const resolvedModelSlug = matchedModel?.slug ?? target.modelSlug ?? null;
      const acpOptionsPatch: Record<string, unknown> | undefined =
        target.acpOptions || resolvedModelSlug
          ? {
              ...(target.acpOptions ?? {}),
              ...(resolvedModelSlug ? { [modelOptionId]: resolvedModelSlug } : {}),
            }
          : undefined;
      const modelLabel = matchedModel?.name ?? resolvedModelSlug ?? 'default';
      return {
        target,
        entries: [{ type: 'acp', id: acp.id, entity: acp }],
        acpOptionsPatch,
        descriptor: {
          kind: 'acp',
          acpProviderId: acp.id,
          registryId: acp.registryId ?? null,
          continuationKey: acp.continuationKey ?? null,
          modelSlug: resolvedModelSlug,
          label: resolvedModelSlug ? `${acp.name}:${modelLabel}` : acp.name,
          available: Boolean(acp.command?.trim()),
        },
        harnessLabel: acp.name,
        modelLabel,
        displayLabel: resolvedModelSlug ? `${acp.name}:${modelLabel}` : acp.name,
      };
    }

    const agent = await this.dataSource.getRepository(AgentEntity).findOne({
      where: { id: target.agentId },
      relations: { model: { provider: true }, acpProvider: true },
    });
    if (!agent) {
      throw new BadRequestException(`Agente "${target.agentId}" não encontrado.`);
    }

    const firstSeq = agent.executionSequence?.[0];
    if (firstSeq?.type === 'acp' || agent.acpProvider?.id) {
      const acpId = (firstSeq?.type === 'acp' ? firstSeq.id : agent.acpProvider!.id) as UUID;
      const resolvedAcp = await this.resolve({
        kind: 'acp',
        acpProviderId: acpId,
        modelSlug: target.modelSlug ?? null,
      });
      const label = agent.type === AgentType.ACP_DIRECT ? resolvedAcp.harnessLabel : agent.name;
      return {
        ...resolvedAcp,
        target,
        targetAgent: agent,
        harnessLabel: label,
        displayLabel: target.modelSlug ? `${label}:${resolvedAcp.modelLabel}` : label,
      };
    }

    const allModels = this.dataSource.hasMetadata(ModelEntity) ? await this.dataSource.getRepository(ModelEntity).find({ relations: { provider: true } }) : [];
    const modelsById = new Map(allModels.map((model) => [model.id, model]));
    const configuredChoices = this.collectNativeAgentModels(agent, modelsById);

    if (target.modelSlug?.trim()) {
      const requested = target.modelSlug.trim();
      const requestedLower = requested.toLowerCase();
      const requestedSlug = toModelMentionSlug(requested);
      const matched = configuredChoices.find(
        (choice) => choice.model.id === requested || choice.model.name.toLowerCase() === requestedLower || choice.slug === requestedSlug,
      );
      if (!matched) {
        const availableNames = configuredChoices.map((choice) => choice.model.name).join(', ') || 'nenhum';
        throw new BadRequestException(`Modelo "${requested}" não está configurado no agente "${agent.name}" (disponíveis: ${availableNames}).`);
      }
      const resolvedModel = await this.resolve({
        kind: 'model',
        modelId: matched.model.id,
        credentialId: target.credentialId ?? matched.credentialId ?? null,
      });
      return {
        ...resolvedModel,
        target,
        targetAgent: agent,
        harnessLabel: agent.name,
        displayLabel: `${agent.name}:${resolvedModel.modelLabel}`,
      };
    }

    const primaryChoice = configuredChoices[0];
    const modelId = primaryChoice?.model.id ?? ((firstSeq?.type === 'model' ? firstSeq.id : agent.model?.id) as UUID | undefined);
    if (!modelId) {
      throw new BadRequestException(`Agente "${agent.name}" não possui motor configurado.`);
    }
    const resolvedModel = await this.resolve({
      kind: 'model',
      modelId,
      credentialId: target.credentialId ?? primaryChoice?.credentialId ?? firstSeq?.credentialId ?? null,
    });
    return {
      ...resolvedModel,
      target,
      targetAgent: agent,
      harnessLabel: agent.name,
      displayLabel: `${agent.name}:${resolvedModel.modelLabel}`,
    };
  }

  async findAlternateOAuthAccount(providerName: string, currentCredentialId?: string | null): Promise<OAuthConnectionEntity | null> {
    if (!this.dataSource?.isInitialized || !this.dataSource.hasMetadata(OAuthConnectionEntity)) return null;
    const rows = await this.dataSource.getRepository(OAuthConnectionEntity).find({
      where: { providerName, status: 'connected' },
      order: { isDefault: 'DESC', createdAt: 'ASC' },
    });
    return rows.find((row) => row.id !== currentCredentialId) ?? null;
  }

  async listAvailableTargets(projectId?: string | null, query?: string): Promise<AvailableExecutionTargetSummary[]> {
    if (!this.dataSource?.isInitialized) return [];
    const results: AvailableExecutionTargetSummary[] = [];

    const [agents, acps, allModels, oauths] = await Promise.all([
      this.dataSource.hasMetadata(AgentEntity)
        ? this.dataSource.getRepository(AgentEntity).find({
            relations: { model: { provider: true }, acpProvider: true },
          })
        : Promise.resolve([]),
      this.dataSource.hasMetadata(AcpProviderEntity) ? this.dataSource.getRepository(AcpProviderEntity).find() : Promise.resolve([]),
      this.dataSource.hasMetadata(ModelEntity) ? this.dataSource.getRepository(ModelEntity).find({ relations: { provider: true } }) : Promise.resolve([]),
      this.dataSource.hasMetadata(OAuthConnectionEntity)
        ? this.dataSource.getRepository(OAuthConnectionEntity).find({ where: { status: 'connected' } })
        : Promise.resolve([]),
    ]);

    const modelsById = new Map(allModels.map((model) => [model.id, model]));
    const acpsById = new Map(acps.map((acp) => [acp.id, acp]));
    const oauthById = new Map(oauths.map((conn) => [conn.id, conn]));
    const representedAcpIds = new Set<string>();
    const seenTokens = new Set<string>();

    const pushUnique = (item: AvailableExecutionTargetSummary) => {
      const key = `${item.mentionToken.toLowerCase()}:${JSON.stringify(item.ref)}`;
      if (seenTokens.has(key)) return;
      seenTokens.add(key);
      results.push(item);
    };

    // Prioritize project-scoped agents over identically named global agents (e.g., avoid duplicate @lilkagent),
    // while always including all global ACP_DIRECT harnesses.
    const projectAgents = projectId ? agents.filter((agent) => agent.type !== AgentType.SYSTEM && agent.scopeProjectId === projectId) : [];
    const projectSlugs = new Set(projectAgents.map((agent) => toMentionSlug(agent.name)));
    const orderedAgents: AgentEntity[] = [...projectAgents];
    for (const agent of agents) {
      if (agent.type === AgentType.SYSTEM) continue;
      if (agent.scopeProjectId) {
        if (!projectId) orderedAgents.push(agent);
        continue;
      }
      if (agent.type === AgentType.ACP_DIRECT) {
        orderedAgents.push(agent);
        continue;
      }
      if (!projectId || !projectSlugs.has(toMentionSlug(agent.name))) {
        orderedAgents.push(agent);
      }
    }

    for (const agent of orderedAgents) {
      const agentSlug = toMentionSlug(agent.name);
      const firstSeq = agent.executionSequence?.[0];
      const acpId = firstSeq?.type === 'acp' ? firstSeq.id : (agent.acpProvider?.id ?? agent.managedAcpProviderId ?? null);
      const linkedAcp = acpId ? (acpsById.get(acpId) ?? agent.acpProvider ?? null) : null;

      if (linkedAcp) {
        representedAcpIds.add(linkedAcp.id);
        const configuredAcpModel = typeof agent.acpOptions?.model === 'string' && agent.acpOptions.model.trim() ? agent.acpOptions.model.trim() : null;
        const primaryModelLabel = configuredAcpModel ?? linkedAcp.discoveredModels?.[0]?.name ?? `${linkedAcp.name} · ACP`;
        pushUnique({
          ref: { kind: 'agent', agentId: agent.id },
          kind: 'agent',
          mentionToken: `@agent:${agentSlug}`,
          harnessLabel: agent.name,
          modelLabel: primaryModelLabel,
          displayLabel: `${agent.name} · ${primaryModelLabel}`,
          description: agent.description || (agent.type === AgentType.ACP_DIRECT ? 'Harness ACP' : 'Agente ACP'),
        });

        for (const model of linkedAcp.discoveredModels ?? []) {
          const modelSlug = toModelMentionSlug(model.slug);
          pushUnique({
            ref: { kind: 'agent', agentId: agent.id, modelSlug: model.slug },
            kind: 'harness-model',
            mentionToken: `@agent:${agentSlug}:${modelSlug}`,
            harnessLabel: agent.name,
            modelLabel: model.name,
            displayLabel: `${agent.name}:${model.name}`,
            description: `${agent.name} · ${model.slug}`,
          });
        }
        continue;
      }

      const nativeModels = this.collectNativeAgentModels(agent, modelsById);
      const directModelId = firstSeq?.type === 'model' ? firstSeq.id : agent.model?.id;
      const directModel = directModelId ? (modelsById.get(directModelId) ?? agent.model ?? null) : null;
      const primaryModelLabel = nativeModels[0]?.model.name ?? directModel?.name ?? agent.model?.name ?? 'Sem modelo';
      const modelSummary =
        directModel && (directModel.executionSequence?.length || directModel.routerConfig) && nativeModels.length > 0
          ? `${directModel.name} (${nativeModels
              .map((item) => item.model.name)
              .slice(0, 3)
              .join(' → ')})`
          : primaryModelLabel;

      pushUnique({
        ref: { kind: 'agent', agentId: agent.id },
        kind: 'agent',
        mentionToken: `@agent:${agentSlug}`,
        harnessLabel: agent.name,
        modelLabel: modelSummary,
        displayLabel: `${agent.name} · ${modelSummary}`,
        description: agent.description || 'Agente',
      });

      for (const choice of nativeModels) {
        const accountSuffix = this.formatCredentialSuffix(choice.model, choice.credentialId, oauthById);
        const displayModelName = accountSuffix ? `${choice.model.name} (${accountSuffix})` : choice.model.name;
        pushUnique({
          ref: {
            kind: 'agent',
            agentId: agent.id,
            modelSlug: choice.model.name,
            ...(choice.credentialId ? { credentialId: choice.credentialId } : {}),
          },
          kind: 'harness-model',
          mentionToken: `@agent:${agentSlug}:${choice.slug}`,
          harnessLabel: agent.name,
          modelLabel: displayModelName,
          displayLabel: `${agent.name}:${displayModelName}`,
          description: `${agent.name} · ${choice.model.provider?.name ?? 'LLM'}`,
        });
      }
    }

    // Fallback for any standalone ACP provider not yet synced to an ACP_DIRECT agent.
    for (const acp of acps) {
      if (representedAcpIds.has(acp.id)) continue;
      const harnessSlug = toMentionSlug(acp.name);
      for (const model of acp.discoveredModels ?? []) {
        const modelSlug = toModelMentionSlug(model.slug);
        pushUnique({
          ref: { kind: 'acp', acpProviderId: acp.id, modelSlug: model.slug },
          kind: 'harness-model',
          mentionToken: `@agent:${harnessSlug}:${modelSlug}`,
          harnessLabel: acp.name,
          modelLabel: model.name,
          displayLabel: `${acp.name}:${model.name}`,
          description: `${acp.name} · ${model.slug}`,
        });
      }
    }

    const q = query?.trim().toLowerCase();
    if (!q) return results;
    const words = q
      .replace(/[>:/-]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
    return results.filter((item) => {
      const haystack = `${item.mentionToken} ${item.harnessLabel} ${item.modelLabel} ${item.displayLabel} ${item.description ?? ''}`.toLowerCase();
      return words.every((word) => haystack.includes(word));
    });
  }

  /**
   * Collects every concrete generative model configured on a native Lilka agent:
   * its primary model, explicit `executionSequence` / `fallbackModelIds` entries,
   * and any concrete fallback/router steps inside a configured Custom Model.
   */
  private collectNativeAgentModels(agent: AgentEntity, modelsById: ReadonlyMap<string, ModelEntity>): AgentModelChoice[] {
    const queue: Array<{ modelId: string; credentialId?: UUID }> = [];
    for (const entry of agent.executionSequence ?? []) {
      if (entry.type === 'model' && entry.id) {
        queue.push({ modelId: entry.id, credentialId: entry.credentialId });
      }
    }
    if (agent.model?.id) {
      queue.push({ modelId: agent.model.id });
    }
    for (const fallbackId of agent.fallbackModelIds ?? []) {
      if (fallbackId) queue.push({ modelId: fallbackId });
    }

    const choices: AgentModelChoice[] = [];
    const seenConcrete = new Set<string>();
    const visitedComposite = new Set<string>();

    const visit = (modelId: string, credentialId?: UUID) => {
      const model = modelsById.get(modelId) ?? (agent.model?.id === modelId ? agent.model : undefined);
      if (!model) return;

      const isComposite = Boolean(model.executionSequence?.length || model.routerConfig);
      if (isComposite) {
        if (visitedComposite.has(model.id)) return;
        visitedComposite.add(model.id);
        for (const step of model.executionSequence ?? []) {
          if (step.type === 'model' && step.id) {
            visit(step.id, step.credentialId ?? credentialId);
          }
        }
        for (const step of routerModelEntries(model.routerConfig)) {
          if (step.type === 'model' && step.id) {
            visit(step.id, step.credentialId ?? credentialId);
          }
        }
        return;
      }

      const key = `${model.id}:${credentialId ?? ''}`;
      if (seenConcrete.has(key)) return;
      seenConcrete.add(key);
      choices.push({
        model,
        credentialId,
        slug: toModelMentionSlug(model.name),
      });
    };

    for (const item of queue) {
      visit(item.modelId, item.credentialId);
    }

    return choices;
  }

  private formatCredentialSuffix(model: ModelEntity, credentialId: UUID | undefined, oauthById: ReadonlyMap<string, OAuthConnectionEntity>): string | null {
    if (!credentialId) return null;
    const oauth = oauthById.get(credentialId);
    if (oauth) return oauth.label?.trim() || oauth.userEmail || oauth.userName || oauth.id.slice(0, 8);
    const cred = model.provider?.credentials?.find((entry) => entry.id === credentialId);
    return cred?.name?.trim() || null;
  }

  private async resolveCredentialLabel(
    providerName: string,
    credentialId?: string,
    providerCredentials?: Array<{ id: string; name: string }>,
  ): Promise<string | null> {
    if (!credentialId) return null;
    if (providerName === 'openai-account' && this.dataSource?.hasMetadata(OAuthConnectionEntity)) {
      const conn = await this.dataSource.getRepository(OAuthConnectionEntity).findOne({ where: { id: credentialId } });
      if (conn) return conn.label?.trim() || conn.userEmail || conn.userName || conn.id.slice(0, 8);
    }
    const found = providerCredentials?.find((entry) => entry.id === credentialId);
    return found?.name ?? null;
  }
}

function toMentionSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function toModelMentionSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9._/-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
