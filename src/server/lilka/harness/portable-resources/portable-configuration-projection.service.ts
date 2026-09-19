import { Injectable } from '@nestjs/common';
import { portableCognitiveEngines } from '@/server/shared/portable/cognitive-policy.schema';
import type { ProjectSnapshot } from '@/server/shared/schemas/project-snapshot.schema';
import { PortableConfigurationStore } from './portable-configuration-store.service';

const stableId = (ref: string): string => (ref.includes(':') ? ref.slice(ref.indexOf(':') + 1).toLocaleLowerCase() : ref.toLocaleLowerCase());

@Injectable()
export class PortableConfigurationProjectionService {
  constructor(private readonly store: PortableConfigurationStore) {}

  async project(root: string, snapshot: ProjectSnapshot): Promise<void> {
    const instructions = snapshot.harness.guides.find((guide) => guide.kind === 'project-instructions');
    if (instructions) await this.store.writeInstructions(root, instructions.content);

    for (const skill of snapshot.harness.skills) {
      await this.store.writeSkill(root, { id: stableId(skill.ref), files: skill.files });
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
      const decisionRefs = new Set(
        portableCognitiveEngines(agent.cognitivePolicy)
          .filter((engine) => engine.kind === 'decision')
          .map((engine) => engine.ref),
      );
      const decisionRequirements = snapshot.harness.decisionModels?.filter((item) => decisionRefs.has(item.ref));
      await this.store.writeAgent(root, {
        metadata: { id: stableId(agent.ref), name: agent.name, description: agent.description, 'lilka-schema': 2, enabled: true },
        systemPrompt: agent.systemPrompt ?? '',
        config: {
          backendRequirements: (agent.executionSequence ?? []).flatMap((entry) => (entry.ref ? [entry.ref] : [])),
          modelRequirements: agent.modelRef ? [agent.modelRef] : [],
          skillRefs: agent.skillRefs,
          mcpRefs: agent.mcpRefs,
          toolRefs,
          skillUseMode: agent.skillUseMode,
          mcpUseMode: agent.mcpUseMode,
          toolUseMode: agent.toolUseMode,
          toolExecutionMode: agent.toolExecutionMode,
          executionSequence: agent.executionSequence ?? [],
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
          ...(agent.cognitivePolicy !== undefined ? { cognitivePolicy: agent.cognitivePolicy } : {}),
          ...(decisionRequirements?.length ? { decisionRequirements } : {}),
        },
      });
    }

    for (const agency of snapshot.harness.agencies) {
      const currentVersion = agency.versions.find((version) => version.isCurrent)?.version ?? Math.max(1, ...agency.versions.map((version) => version.version));
      await this.store.writeAgency(root, {
        metadata: { id: stableId(agency.ref), name: agency.name, description: agency.description, 'lilka-schema': 1, version: Math.max(1, currentVersion) },
        config: {
          entryStepId: agency.entryStepRef,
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
          })),
        },
      });
    }
  }
}
