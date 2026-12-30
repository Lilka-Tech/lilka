import { Inject, Injectable } from '@nestjs/common';
import { resolveUniqueSlug, toDotAgentsSlug } from '@/server/shared/dotagents';
import { AgentCognitiveKind } from '@/server/shared/enums/agents/agent-cognitive-kind.enum';
import { portableBackendId } from '@/server/shared/portable/backend-id';
import {
  ModelSnapshotSchema,
  type ProjectSnapshot,
  ProviderSnapshotSchema,
  snapshotExecutionBackendRef,
} from '@/server/shared/schemas/project-snapshot.schema';
import { type DecisionGraphV1, DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';
import { PortableFilesystem } from '../portable/portable-filesystem.service';
import { PortableConfigurationImportService } from './portable-configuration-import.service';
import { PortableConfigurationStore } from './portable-configuration-store.service';

const stableId = (ref: string): string => (ref.includes(':') ? ref.slice(ref.indexOf(':') + 1).toLocaleLowerCase() : ref.toLocaleLowerCase());

function normalizeProjectedDecisionGraph(graph: ProjectSnapshot['harness']['agents'][number]['decisionGraph']): DecisionGraphV1 | null {
  return graph == null ? null : DecisionGraphV1Schema.parse(graph);
}

@Injectable()
export class PortableConfigurationProjectionService {
  constructor(
    @Inject(PortableConfigurationStore) private readonly store: PortableConfigurationStore,
    @Inject(PortableFilesystem) private readonly filesystem?: PortableFilesystem,
    @Inject(PortableConfigurationImportService) private readonly importer?: PortableConfigurationImportService,
  ) {}

  async project(root: string, snapshot: ProjectSnapshot, options: { pruneMissing?: boolean } = {}): Promise<void> {
    const builtins = new Set((snapshot.harness.builtinToolRequirements ?? []).map((tool) => tool.ref));
    for (const agent of snapshot.harness.agents) {
      const unsupported = [...agent.mcpRefs, ...agent.toolPermissionRefs.filter((ref) => !builtins.has(ref))];
      if (unsupported.length) throw new Error(`Automatic .agents sharing cannot preserve dependencies for agent "${agent.name}": ${unsupported.join(', ')}`);
    }
    const boundPlugins = snapshot.harness.plugins.filter((plugin) => plugin.bindings.length);
    if (boundPlugins.length)
      throw new Error(`Automatic .agents sharing cannot preserve native plugin bindings: ${boundPlugins.map((plugin) => plugin.ref).join(', ')}`);

    const existing = this.importer ? await this.importer.inspect(root).catch(() => []) : [];
    const existingById = new Map(existing.map((entry) => [`${entry.kind}:${entry.id.toLocaleLowerCase()}`, entry]));

    const usedSkillSlugs = new Set<string>();
    const activeSkillIds = new Set<string>();
    for (const skill of [...snapshot.harness.skills].sort((a, b) => stableId(a.ref).localeCompare(stableId(b.ref)))) {
      const id = stableId(skill.ref);
      activeSkillIds.add(id);
      const slug = resolveUniqueSlug(toDotAgentsSlug(skill.name, 80, id), usedSkillSlugs);
      usedSkillSlugs.add(slug);
      const previous = existingById.get(`skill:${id}`);
      const nextDir = `skills/${slug}`;
      if (previous && previous.path !== nextDir && this.filesystem) {
        await this.filesystem.rename(root, previous.path, nextDir).catch(() => undefined);
      }
      await this.store.writeSkill(root, {
        id,
        slug,
        files: skill.files,
        metadata: {
          name: skill.name,
          description: skill.description,
          clonedFrom: skill.clonedFrom,
        },
      });
    }

    const usedAgentSlugs = new Set<string>();
    const activeAgentIds = new Set<string>();
    for (const agent of [...snapshot.harness.agents].sort((a, b) => stableId(a.ref).localeCompare(stableId(b.ref)))) {
      const id = stableId(agent.ref);
      activeAgentIds.add(id);
      const slug = resolveUniqueSlug(toDotAgentsSlug(agent.name, 80, id), usedAgentSlugs);
      usedAgentSlugs.add(slug);
      const previous = existingById.get(`agent:${id}`);
      const prevDir = previous ? previous.path.replace(/\/agent\.md$/, '') : null;
      const nextDir = `agents/${slug}`;
      if (prevDir && prevDir !== nextDir && this.filesystem) {
        await this.filesystem.rename(root, prevDir, nextDir).catch(() => undefined);
      }

      const toolRefs = agent.toolPermissionRefs.filter((ref) => ref.startsWith('tool:'));
      const configuredSequence = (agent.executionSequence ?? []).map((entry) => {
        const ref = snapshotExecutionBackendRef(entry);
        return { ...entry, ref, id: portableBackendId(ref) };
      });
      const firstBackend = configuredSequence[0];
      const executionSequence =
        configuredSequence.length === 1 &&
        firstBackend?.type === 'model' &&
        !firstBackend.credentialId &&
        snapshotExecutionBackendRef(firstBackend) === agent.modelRef
          ? []
          : configuredSequence;
      const backendRefs = new Set(
        [agent.modelRef, agent.generationModelRef, ...(agent.executionSequence ?? []).map(snapshotExecutionBackendRef)].filter((ref): ref is string =>
          Boolean(ref),
        ),
      );
      const pendingRefs = [...backendRefs];
      for (let index = 0; index < pendingRefs.length; index++) {
        const model = snapshot.harness.models.find((item) => item.ref === pendingRefs[index]);
        for (const entry of model?.executionSequence ?? []) {
          const ref = snapshotExecutionBackendRef(entry);
          if (!backendRefs.has(ref)) {
            backendRefs.add(ref);
            pendingRefs.push(ref);
          }
        }
      }
      const modelDefinitions = snapshot.harness.models
        .filter((model) => backendRefs.has(model.ref))
        .map((model) =>
          ModelSnapshotSchema.parse({
            ...model,
            ...(model.executionSequence
              ? {
                  executionSequence: model.executionSequence.map((entry) => {
                    const ref = snapshotExecutionBackendRef(entry);
                    return { ...entry, ref, id: portableBackendId(ref) };
                  }),
                }
              : {}),
          }),
        );
      const providerRefs = new Set(modelDefinitions.map((model) => model.providerRef));
      const providerDependencies = snapshot.harness.providers
        .filter((provider) => providerRefs.has(provider.ref))
        .map((provider) => ProviderSnapshotSchema.parse(provider));
      const acpDependencies = snapshot.harness.acpProviders?.filter((provider) => backendRefs.has(provider.ref));

      await this.store.writeAgent(
        root,
        {
          metadata: {
            id,
            name: agent.name,
            description: agent.description,
            enabled: true,
          },
          systemPrompt: agent.systemPrompt ?? '',
          config: {
            backendRequirements: executionSequence.flatMap((entry) => (entry.ref ? [entry.ref] : [])),
            modelRequirements: agent.modelRef ? [agent.modelRef] : [],
            generationModelRef: agent.generationModelRef ?? null,
            ...(modelDefinitions.length ? { modelDefinitions } : {}),
            ...(providerDependencies.length ? { providerDependencies } : {}),
            ...(acpDependencies?.length ? { acpDependencies } : {}),
            ...(snapshot.harness.builtinToolRequirements?.length
              ? {
                  builtinToolDependencies: snapshot.harness.builtinToolRequirements.filter((tool) => toolRefs.includes(tool.ref)),
                }
              : {}),
            skillRefs: agent.skillRefs,
            mcpRefs: agent.mcpRefs,
            toolRefs,
            advisorBindings: agent.advisorBindings,
            skillUseMode: agent.skillUseMode,
            mcpUseMode: agent.mcpUseMode,
            toolUseMode: agent.toolUseMode,
            toolExecutionMode: agent.toolExecutionMode,
            injectSkillMarkdown: agent.injectSkillMarkdown,
            generativeUiEnabled: agent.generativeUiEnabled,
            injectKnowledgeContext: agent.injectKnowledgeContext,
            injectProjectMemory: agent.injectProjectMemory,
            injectUserMemory: agent.injectUserMemory,
            knowledgeLabRefs: agent.knowledgeLabRefs,
            contextStrategy: agent.contextStrategy,
            agentType: agent.type,
            cognitiveKind: agent.cognitiveKind ?? AgentCognitiveKind.SYSTEM_2,
            explorationConfig: agent.explorationConfig ?? null,
            executionSequence,
            hookPack: previous?.kind === 'agent' ? previous.document.config.hookPack : undefined,
            supportModel:
              (agent as { capabilityModels?: { support?: string | null } | null }).capabilityModels?.support ??
              (previous?.kind === 'agent' ? previous.document.config.supportModel : undefined),
            capabilityModels:
              (agent as { capabilityModels?: Record<string, string | null | undefined> | null }).capabilityModels ??
              (previous?.kind === 'agent' ? previous.document.config.capabilityModels : undefined),
            decisionGraph: normalizeProjectedDecisionGraph(agent.decisionGraph),
            actionSurface: null,
            generation: {
              temperature: agent.temperature,
              topP: agent.topP,
              presencePenalty: agent.presencePenalty,
              frequencyPenalty: agent.frequencyPenalty,
              reasoningEffort: agent.reasoningEffort,
            },
          },
        },
        slug,
      );
    }

    const usedAgencySlugs = new Set<string>();
    const activeAgencyIds = new Set<string>();
    for (const agency of [...snapshot.harness.agencies].sort((a, b) => stableId(a.ref).localeCompare(stableId(b.ref)))) {
      const id = stableId(agency.ref);
      activeAgencyIds.add(id);
      const slug = resolveUniqueSlug(toDotAgentsSlug(agency.name, 80, id), usedAgencySlugs);
      usedAgencySlugs.add(slug);
      const previous = existingById.get(`agency:${id}`);
      const prevDir = previous ? previous.path.replace(/\/line\.md$/, '') : null;
      const nextDir = `lines/${slug}`;
      if (prevDir && prevDir !== nextDir && this.filesystem) {
        await this.filesystem.rename(root, prevDir, nextDir).catch(() => undefined);
      }

      await this.store.writeLine(
        root,
        {
          metadata: {
            id,
            name: agency.name,
            description: agency.description,
            version: 1,
          },
          config: {
            entryStepId: agency.entryStepRef,
            ...(agency.continuousLoop ? { continuousLoop: true } : {}),
            conversationProcessing: agency.conversationProcessing ?? null,
            output: { path: null, format: agency.outputFormat ?? 'md' },
            steps: agency.steps.map((step) => ({
              id: step.ref,
              name: step.name,
              description: step.description ?? null,
              kind: step.stepKind,
              agentRef: step.agentRef ?? null,
              subAgencyRef: step.subAgencyRef ?? null,
              parentId: step.parentRef ?? null,
              allowedNextStepIds: step.allowedNextStepRefs,
              maxRetries: step.maxRetries,
              stationConfig: step.stationConfig,
              curationStage: step.curationStage,
            })),
          },
        },
        slug,
      );
    }

    const usedCommandSlugs = new Set<string>();
    const activeCommandIds = new Set<string>();
    for (const command of [...snapshot.harness.commands].sort((a, b) => stableId(a.ref).localeCompare(stableId(b.ref)))) {
      const id = stableId(command.ref);
      activeCommandIds.add(id);
      const slug = resolveUniqueSlug(toDotAgentsSlug(command.name, 80, id), usedCommandSlugs);
      usedCommandSlugs.add(slug);
      const previous = existingById.get(`command:${id}`);
      const nextPath = `commands/${slug}.md`;
      if (previous && previous.path !== nextPath && this.filesystem) {
        await this.filesystem.remove(root, previous.path).catch(() => undefined);
      }
      await this.store.writeCommand(root, command, slug);
    }

    const usedTriggerSlugs = new Set<string>();
    const activeTriggerIds = new Set<string>();
    for (const trigger of [...snapshot.triggers].sort((a, b) => stableId(a.ref).localeCompare(stableId(b.ref)))) {
      const id = stableId(trigger.ref);
      activeTriggerIds.add(id);
      const slug = resolveUniqueSlug(toDotAgentsSlug(trigger.name || trigger.type, 80, id), usedTriggerSlugs);
      usedTriggerSlugs.add(slug);
      const previous = existingById.get(`trigger:${id}`);
      const nextPath = `triggers/${slug}.md`;
      if (previous && previous.path !== nextPath && this.filesystem) {
        await this.filesystem.remove(root, previous.path).catch(() => undefined);
      }
      await this.store.writeTrigger(root, trigger, slug);
    }

    const usedEvalProposalSlugs = new Set<string>();
    const activeEvalProposalIds = new Set<string>();
    for (const improvement of [...snapshot.evalProposals].sort((a, b) => stableId(a.ref).localeCompare(stableId(b.ref)))) {
      const id = stableId(improvement.ref);
      activeEvalProposalIds.add(id);
      const slug = resolveUniqueSlug(toDotAgentsSlug(improvement.title, 80, id), usedEvalProposalSlugs);
      usedEvalProposalSlugs.add(slug);
      const previous = existingById.get(`eval-proposal:${id}`);
      const nextPath = `evals/proposals/${slug}.md`;
      if (previous && previous.path !== nextPath && this.filesystem) {
        await this.filesystem.remove(root, previous.path).catch(() => undefined);
      }
      await this.store.writeEvalProposal(root, improvement, slug);
    }

    if (options.pruneMissing && this.filesystem) {
      for (const entry of existing) {
        const id = entry.id.toLocaleLowerCase();
        if (entry.kind === 'skill' && !activeSkillIds.has(id)) await this.filesystem.remove(root, entry.path);
        else if (entry.kind === 'agent' && !activeAgentIds.has(id)) await this.filesystem.remove(root, entry.path);
        else if (entry.kind === 'agency' && !activeAgencyIds.has(id)) await this.filesystem.remove(root, entry.path);
        else if (entry.kind === 'command' && !activeCommandIds.has(id)) await this.filesystem.remove(root, entry.path);
        else if (entry.kind === 'trigger' && !activeTriggerIds.has(id)) await this.filesystem.remove(root, entry.path);
        else if (entry.kind === 'eval-proposal' && !activeEvalProposalIds.has(id)) await this.filesystem.remove(root, entry.path);
      }
    }
  }
}
