import { Inject, Injectable } from '@nestjs/common';
import { canonicalizePortableCognitivePolicy, portableBackendId } from '@/server/shared/portable/cognitive-policy.schema';
import { type ProjectSnapshot, snapshotExecutionBackendRef } from '@/server/shared/schemas/project-snapshot.schema';
import { PortableConfigurationStore } from './portable-configuration-store.service';

const stableId = (ref: string): string => (ref.includes(':') ? ref.slice(ref.indexOf(':') + 1).toLocaleLowerCase() : ref.toLocaleLowerCase());

@Injectable()
export class PortableConfigurationProjectionService {
  constructor(@Inject(PortableConfigurationStore) private readonly store: PortableConfigurationStore) {}

  async project(root: string, snapshot: ProjectSnapshot): Promise<void> {
    const builtins = new Set((snapshot.harness.builtinToolRequirements ?? []).map((tool) => tool.ref));
    for (const agent of snapshot.harness.agents) {
      const unsupported = [...agent.mcpRefs, ...agent.toolPermissionRefs.filter((ref) => !builtins.has(ref))];
      if (unsupported.length) throw new Error(`Automatic .agents sharing cannot preserve dependencies for agent "${agent.name}": ${unsupported.join(', ')}`);
    }
    const boundPlugins = snapshot.harness.plugins.filter((plugin) => plugin.bindings.length);
    if (boundPlugins.length)
      throw new Error(`Automatic .agents sharing cannot preserve native plugin bindings: ${boundPlugins.map((plugin) => plugin.ref).join(', ')}`);

    const instructions = snapshot.harness.guides.find((guide) => guide.kind === 'project-instructions');
    if (instructions) await this.store.writeInstructions(root, instructions.content);

    for (const skill of snapshot.harness.skills) {
      await this.store.writeSkill(root, {
        id: stableId(skill.ref),
        files: skill.files,
        metadata: {
          name: skill.name,
          description: skill.description,
          clonedFrom: skill.clonedFrom,
        },
      });
    }

    const projectedTypes = new Set<string>();
    for (const guide of snapshot.harness.guides) {
      if (guide.kind === 'project-instructions') continue;
      if (!projectedTypes.has(guide.kind)) {
        await this.store.writeGuideType(root, {
          slug: guide.kind,
          displayName: guide.kind
            .split('-')
            .map((word) => `${word.slice(0, 1).toLocaleUpperCase()}${word.slice(1)}`)
            .join(' '),
          description: '',
        });
        projectedTypes.add(guide.kind);
      }
      const selectedAgentIds = guide.bindings.map((binding) => stableId(binding.agentRef));
      await this.store.writeGuide(root, guide.kind, stableId(guide.ref), {
        metadata: {
          id: stableId(guide.ref),
          name: guide.name,
          description: guide.description,
          'lilka-schema': 1,
          loading: guide.loading,
          audience: guide.audience ?? (guide.isPublic ? 'all-project-agents' : 'selected-agents'),
          'agent-ids': selectedAgentIds,
          'always-load-for-agent-ids': guide.bindings
            .filter((binding) => binding.alwaysLoadForAgent ?? binding.mode === 'required')
            .map((binding) => stableId(binding.agentRef)),
          'intent-matchers': guide.matchers.intents,
          'path-matchers': guide.matchers.paths,
          'tool-matchers': guide.matchers.tools,
          enabled: true,
        },
        content: guide.content,
      });
    }

    for (const agent of snapshot.harness.agents) {
      const toolRefs = agent.toolPermissionRefs.filter((ref) => ref.startsWith('tool:'));
      const decisionRequirements = snapshot.harness.decisionModels?.length ? snapshot.harness.decisionModels : undefined;
      const configuredSequence = (agent.executionSequence ?? []).map((entry) => {
        const ref = snapshotExecutionBackendRef(entry);
        return { ...entry, ref, id: portableBackendId(ref) };
      });
      // The legacy primary model and a singleton sequence have the same execution contract.
      // Bootstrap backfills the sequence from modelId; that representation change must not
      // appear as a user edit or conflict with a remote edit made while this app was stopped.
      const firstBackend = configuredSequence[0];
      const executionSequence =
        configuredSequence.length === 1 && firstBackend?.type === 'model' && snapshotExecutionBackendRef(firstBackend) === agent.modelRef
          ? []
          : configuredSequence;
      const backendRefs = new Set([agent.modelRef, ...(agent.executionSequence ?? []).map((entry) => entry.ref)]);
      const modelDependencies = snapshot.harness.models
        .filter((model) => backendRefs.has(model.ref))
        .map((model) => ({
          ref: model.ref,
          name: model.name,
          remoteId: model.remoteId,
          providerName: snapshot.harness.providers.find((provider) => provider.ref === model.providerRef)?.name ?? '',
        }));
      const acpDependencies = snapshot.harness.acpProviders?.filter((provider) => backendRefs.has(provider.ref));
      await this.store.writeAgent(root, {
        metadata: {
          id: stableId(agent.ref),
          name: agent.name,
          description: agent.description,
          'lilka-schema': 2,
          enabled: true,
        },
        systemPrompt: agent.systemPrompt ?? '',
        config: {
          backendRequirements: executionSequence.flatMap((entry) => (entry.ref ? [entry.ref] : [])),
          modelRequirements: agent.modelRef ? [agent.modelRef] : [],
          ...(modelDependencies.length ? { modelDependencies } : {}),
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
          injectKnowledgeContext: agent.injectKnowledgeContext,
          knowledgeLabRefs: agent.knowledgeLabRefs,
          contextStrategy: agent.contextStrategy,
          agentType: agent.type,
          executionSequence,
          generation: {
            temperature: agent.temperature,
            topP: agent.topP,
            presencePenalty: agent.presencePenalty,
            frequencyPenalty: agent.frequencyPenalty,
            reasoningEffort: agent.reasoningEffort,
          },
          executionStrategy: agent.executionStrategy ?? null,
          decisionModelRef: agent.decisionModelRef ?? null,
          decisionMode: agent.decisionMode,
          decisionPolicy: agent.decisionPolicy ?? null,
          ...(decisionRequirements?.length ? { decisionRequirements } : {}),
          ...(agent.cognitivePolicy ? { cognitivePolicy: canonicalizePortableCognitivePolicy(agent.cognitivePolicy) } : {}),
        },
      });
    }

    for (const agency of snapshot.harness.agencies) {
      const currentVersion = agency.versions.find((version) => version.isCurrent)?.version ?? Math.max(1, ...agency.versions.map((version) => version.version));
      await this.store.writeAgency(root, {
        metadata: {
          id: stableId(agency.ref),
          name: agency.name,
          description: agency.description,
          'lilka-schema': 1,
          version: Math.max(1, currentVersion),
        },
        config: {
          entryStepId: agency.entryStepRef,
          conversationProcessing: agency.conversationProcessing ?? null,
          output: { path: null, format: agency.outputFormat ?? 'md' },
          versions: agency.versions,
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
            curationStage: step.curationStage,
          })),
        },
      });
    }
  }
}
