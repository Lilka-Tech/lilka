import { z } from 'zod';
import { AgentCognitiveKind } from '@/server/shared/enums/agents/agent-cognitive-kind.enum';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import type { AgentExplorationConfig } from '@/server/shared/types/decision-exploration';
import { normalizeAgentCapabilityModels } from '@/shared/models/capability-defaults.schema';
import { parsePortableMarkdown, serializePortableMarkdown } from './portable-markdown';
import {
  type PortableAgencyConfig,
  PortableAgencyConfigSchema,
  type PortableAgencyMetadata,
  PortableAgencyMetadataSchema,
  type PortableAgentConfig,
  PortableAgentConfigSchema,
  type PortableAgentMetadata,
  PortableAgentMetadataSchema,
} from './portable-resource.schemas';

export type PortableAgentDocument = { metadata: PortableAgentMetadata; systemPrompt: string; config: PortableAgentConfig };
export type PortableAgencyDocument = { metadata: PortableAgencyMetadata; config: PortableAgencyConfig };

const RawObjectSchema = z.record(z.string(), z.unknown());

function pruneUndefined(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function parsePortableExplorationConfig(raw: unknown): AgentExplorationConfig | undefined {
  const record = asRecord(raw);
  if (!record) return undefined;
  const parsed = pruneUndefined({
    enabledDomains: record.enabled_domains ?? record.enabledDomains,
    beamWidth: record.beam_width ?? record.beamWidth,
    maxSteps: record.max_steps ?? record.maxSteps,
    stopConfidenceThreshold: record.stop_confidence_threshold ?? record.stopConfidenceThreshold,
    selectionStrategy: record.selection_strategy ?? record.selectionStrategy,
  });
  return Object.keys(parsed).length > 0 ? (parsed as AgentExplorationConfig) : undefined;
}

function serializePortableExplorationConfig(config?: AgentExplorationConfig | null): Record<string, unknown> | undefined {
  if (!config) return undefined;
  const serialized = pruneUndefined({
    enabled_domains: config.enabledDomains?.length ? config.enabledDomains : undefined,
    beam_width: config.beamWidth,
    max_steps: config.maxSteps,
    stop_confidence_threshold: config.stopConfidenceThreshold,
    selection_strategy: config.selectionStrategy,
  });
  return Object.keys(serialized).length > 0 ? serialized : undefined;
}

/**
 * Pure YAML-frontmatter + Markdown-body codec for `.agents/agents/{slug}/agent.md`.
 * All agent configuration (including tools, models, parameters, context, and
 * robust nested configs) lives in YAML frontmatter; the Markdown body IS the
 * agent's system prompt. Zero embedded JSON blocks.
 */
export const PortableAgentCodec = {
  parse(source: string): PortableAgentDocument {
    const { attributes, body } = parsePortableMarkdown(source, RawObjectSchema);

    const removedFields = [
      'executionStrategy',
      'decisionModelRef',
      'decisionMode',
      'decisionPolicy',
      'cognitivePolicy',
      'decisionRequirements',
      'execution_strategy',
      'decision_model_ref',
      'decision_mode',
      'decision_policy',
      'cognitive_policy',
      'decision_requirements',
    ];
    for (const key of removedFields) {
      if (key in attributes && attributes[key] !== undefined) {
        throw new Error(`Agent cognitive topology fields were removed: ${key}`);
      }
    }

    const metadata = PortableAgentMetadataSchema.parse({
      id: attributes.id,
      name: attributes.name,
      description: attributes.description ?? '',
      enabled: attributes.enabled ?? true,
    });

    const parameters = asRecord(attributes.parameters);
    const context = asRecord(attributes.context);
    const capabilities = asRecord(attributes.capabilities);
    const tools = asRecord(attributes.tools) ?? asRecord(capabilities?.tools);
    const skills = asRecord(attributes.skills) ?? asRecord(capabilities?.skills);
    const mcps = asRecord(attributes.mcps) ?? asRecord(capabilities?.mcps);

    const modelRequirements = Array.isArray(attributes.models) ? attributes.models : typeof attributes.model === 'string' ? [attributes.model] : [];

    const generation = pruneUndefined({
      temperature: parameters?.temperature,
      topP: parameters?.top_p,
      presencePenalty: parameters?.presence_penalty,
      frequencyPenalty: parameters?.frequency_penalty,
      reasoningEffort: parameters?.reasoning_effort,
    });

    const config = PortableAgentConfigSchema.parse(
      pruneUndefined({
        backendRequirements: attributes.backend_requirements ?? [],
        modelRequirements,
        generationModelRef: attributes.generation_model,
        modelDependencies: attributes.model_dependencies,
        modelDefinitions: attributes.model_definitions,
        providerDependencies: attributes.provider_dependencies,
        acpDependencies: attributes.acp_dependencies,
        builtinToolDependencies: tools?.builtin_dependencies,
        toolRefs: tools?.allow ?? [],
        toolUseMode: tools?.mode ?? 'progressive',
        toolExecutionMode: tools?.execution ?? 'sync',
        skillRefs: skills?.allow ?? [],
        skillUseMode: skills?.mode ?? 'progressive',
        mcpRefs: mcps?.allow ?? [],
        mcpUseMode: mcps?.mode ?? 'progressive',
        advisorBindings: attributes.advisors,
        knowledgeLabRefs: attributes.knowledge,
        injectSkillMarkdown: context?.inject_skill_markdown,
        generativeUiEnabled: context?.generative_ui,
        injectKnowledgeContext: context?.inject_knowledge,
        injectProjectMemory: context?.inject_project_memory,
        injectUserMemory: context?.inject_user_memory,
        contextStrategy: context?.strategy,
        agentType: attributes.type,
        cognitiveKind: attributes.cognitive_kind ?? attributes.cognitiveKind ?? AgentCognitiveKind.SYSTEM_2,
        explorationConfig: parsePortableExplorationConfig(attributes.exploration ?? attributes.exploration_config),
        executionSequence: attributes.execution_sequence ?? [],
        hookPack: typeof attributes.hook_pack === 'string' && attributes.hook_pack.trim() ? attributes.hook_pack.trim() : undefined,
        supportModel:
          typeof attributes.support_model === 'string' && attributes.support_model.trim()
            ? attributes.support_model.trim()
            : normalizeAgentCapabilityModels(asRecord(attributes.capability_models) as Record<string, string | null | undefined> | null)?.support,
        capabilityModels:
          normalizeAgentCapabilityModels({
            ...(asRecord(attributes.capability_models) as Record<string, string | null | undefined> | null),
            ...(typeof attributes.support_model === 'string' && attributes.support_model.trim() ? { support: attributes.support_model.trim() } : {}),
          }) ?? undefined,
        decisionGraph: attributes.decision_graph,
        actionSurface: attributes.action_surface,
        generation,
      }),
    );

    return {
      metadata,
      systemPrompt: body,
      config,
    };
  },

  serialize(value: PortableAgentDocument): string {
    const metadata = PortableAgentMetadataSchema.parse(value.metadata);
    const config = PortableAgentConfigSchema.parse(value.config);

    const parameters = pruneUndefined({
      temperature: config.generation.temperature ?? undefined,
      top_p: config.generation.topP ?? undefined,
      presence_penalty: config.generation.presencePenalty ?? undefined,
      frequency_penalty: config.generation.frequencyPenalty ?? undefined,
      reasoning_effort: config.generation.reasoningEffort ?? undefined,
    });

    const context = pruneUndefined({
      strategy: config.contextStrategy && config.contextStrategy !== AgentContextStrategy.SLIDING_WINDOW ? config.contextStrategy : undefined,
      inject_skill_markdown: config.injectSkillMarkdown === false ? false : undefined,
      generative_ui: config.generativeUiEnabled === false ? false : undefined,
      inject_knowledge: config.injectKnowledgeContext === false ? false : undefined,
      inject_project_memory: config.injectProjectMemory === false ? false : undefined,
      inject_user_memory: config.injectUserMemory === false ? false : undefined,
    });

    const tools = pruneUndefined({
      mode: config.toolUseMode !== 'progressive' ? config.toolUseMode : undefined,
      execution: config.toolExecutionMode !== 'sync' ? config.toolExecutionMode : undefined,
      allow: config.toolRefs.length ? config.toolRefs : undefined,
      builtin_dependencies: config.builtinToolDependencies?.length ? config.builtinToolDependencies : undefined,
    });

    const skills = pruneUndefined({
      mode: config.skillUseMode !== 'progressive' ? config.skillUseMode : undefined,
      allow: config.skillRefs.length ? config.skillRefs : undefined,
    });

    const mcps = pruneUndefined({
      mode: config.mcpUseMode !== 'progressive' ? config.mcpUseMode : undefined,
      allow: config.mcpRefs.length ? config.mcpRefs : undefined,
    });

    const isSystemOne = config.cognitiveKind === AgentCognitiveKind.SYSTEM_1;
    const exploration = serializePortableExplorationConfig(config.explorationConfig);

    const frontmatter = pruneUndefined({
      id: metadata.id,
      name: metadata.name,
      description: metadata.description.trim() ? metadata.description : undefined,
      enabled: metadata.enabled === false ? false : undefined,
      type: config.agentType && config.agentType !== AgentType.INTERNAL ? config.agentType : undefined,
      cognitive_kind: isSystemOne ? AgentCognitiveKind.SYSTEM_1 : undefined,
      exploration,
      model: config.modelRequirements.length === 1 ? config.modelRequirements[0] : undefined,
      models: config.modelRequirements.length > 1 ? config.modelRequirements : undefined,
      generation_model: isSystemOne ? undefined : (config.generationModelRef ?? undefined),
      backend_requirements: config.backendRequirements.length ? config.backendRequirements : undefined,
      execution_sequence: config.executionSequence.length ? config.executionSequence : undefined,
      model_dependencies: config.modelDependencies?.length ? config.modelDependencies : undefined,
      model_definitions: config.modelDefinitions?.length ? config.modelDefinitions : undefined,
      provider_dependencies: config.providerDependencies?.length ? config.providerDependencies : undefined,
      acp_dependencies: isSystemOne ? undefined : config.acpDependencies?.length ? config.acpDependencies : undefined,
      parameters: !isSystemOne && Object.keys(parameters).length ? parameters : undefined,
      context: !isSystemOne && Object.keys(context).length ? context : undefined,
      tools: !isSystemOne && Object.keys(tools).length ? tools : undefined,
      skills: !isSystemOne && Object.keys(skills).length ? skills : undefined,
      mcps: Object.keys(mcps).length ? mcps : undefined,
      advisors: !isSystemOne && config.advisorBindings?.length ? config.advisorBindings : undefined,
      knowledge: !isSystemOne && config.knowledgeLabRefs?.length ? config.knowledgeLabRefs : undefined,
      hook_pack: isSystemOne ? undefined : (config.hookPack ?? undefined),
      support_model: isSystemOne ? undefined : (config.supportModel ?? config.capabilityModels?.support ?? undefined),
      capability_models: isSystemOne
        ? undefined
        : (normalizeAgentCapabilityModels({
            ...(config.capabilityModels ?? {}),
            ...(config.supportModel && !config.capabilityModels?.support ? { support: config.supportModel } : {}),
          }) ?? undefined),
      decision_graph: config.decisionGraph ?? undefined,
      action_surface: config.actionSurface ?? undefined,
    });

    return serializePortableMarkdown(frontmatter, value.systemPrompt.trim());
  },
};

/**
 * Pure YAML-frontmatter + Markdown-body codec for `.agents/lines/{slug}/line.md`.
 * All workflow configuration (entry station, output, stations, conversation processing)
 * lives in YAML frontmatter; the Markdown body IS the line description/context.
 * Zero embedded JSON blocks.
 */
export const PortableAgencyCodec = {
  parse(source: string): PortableAgencyDocument {
    const { attributes, body } = parsePortableMarkdown(source, RawObjectSchema);

    const description = body.trim() || (typeof attributes.description === 'string' ? attributes.description.trim() : '');
    const metadata = PortableAgencyMetadataSchema.parse({
      id: attributes.id,
      name: attributes.name,
      description,
      version: attributes.version ?? 1,
    });

    const rawOutput = asRecord(attributes.output);
    const rawStations = Array.isArray(attributes.stations) ? attributes.stations : [];

    const config = PortableAgencyConfigSchema.parse(
      pruneUndefined({
        versions: attributes.versions,
        entryStepId: attributes.entry ?? attributes.entry_station ?? null,
        continuousLoop: typeof attributes.continuous_loop === 'boolean' ? attributes.continuous_loop : undefined,
        conversationProcessing: attributes.conversation_processing,
        output: {
          path: (rawOutput?.path as string | null | undefined) ?? null,
          format: (rawOutput?.format as string | undefined) ?? 'md',
        },
        steps: rawStations.map((raw) => {
          const station = asRecord(raw) ?? {};
          return pruneUndefined({
            id: station.id,
            name: station.name,
            description: station.description,
            kind: station.kind ?? 'normal',
            agentRef: station.agent,
            subAgencyRef: station.sub_line,
            parentId: station.parent,
            allowedNextStepIds: station.next ?? [],
            maxRetries: station.max_retries ?? 3,
            stationConfig: station.station_config === undefined ? station.stationConfig : station.station_config,
            qualityGate: station.quality_gate,
            curationStage: station.curation_stage,
          });
        }),
      }),
    );

    return { metadata, config };
  },

  serialize(value: PortableAgencyDocument): string {
    const metadata = PortableAgencyMetadataSchema.parse(value.metadata);
    const config = PortableAgencyConfigSchema.parse(value.config);

    const output =
      config.output.format !== 'md' || config.output.path !== null
        ? pruneUndefined({
            format: config.output.format,
            path: config.output.path ?? undefined,
          })
        : undefined;

    const stations = config.steps.map((step) =>
      pruneUndefined({
        id: step.id,
        name: step.name,
        kind: step.kind !== 'normal' ? step.kind : undefined,
        description: step.description ?? undefined,
        agent: step.agentRef ?? undefined,
        sub_line: step.subAgencyRef ?? undefined,
        parent: step.parentId ?? undefined,
        next: step.allowedNextStepIds.length ? step.allowedNextStepIds : undefined,
        max_retries: step.maxRetries !== 3 ? step.maxRetries : undefined,
        station_config: step.stationConfig,
        quality_gate: step.qualityGate,
        curation_stage: step.curationStage ?? undefined,
      }),
    );

    const frontmatter = pruneUndefined({
      id: metadata.id,
      name: metadata.name,
      version: metadata.version !== 1 ? metadata.version : undefined,
      entry: config.entryStepId ?? undefined,
      continuous_loop: config.continuousLoop ? true : undefined,
      output,
      conversation_processing: config.conversationProcessing ?? undefined,
      versions: config.versions?.length ? config.versions : undefined,
      stations: stations.length ? stations : undefined,
    });

    return serializePortableMarkdown(frontmatter, metadata.description.trim());
  },
};
