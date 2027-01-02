import type { DeepPartial } from 'typeorm';
import { z } from 'zod';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ModelResponseSchema } from '@/server/lilka/models/inbound/dtos/model.dto';
import { AgentCognitiveKind } from '@/server/shared/enums/agents/agent-cognitive-kind.enum';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { NullableAgentIoProfileSchema } from '@/server/shared/specialized-agents/agent-io-profile.schema';
import { AdvisorPolicySchema } from '@/server/shared/types/advisor-policy';
import { AgentDefaultResponsesSchema } from '@/server/shared/types/agent-default-response';
import { NullableAgentExplorationConfigSchema } from '@/server/shared/types/decision-exploration';
import { ACP_FALLBACK_UNSUPPORTED_ERROR, ExecutionBackendEntrySchema, isValidAgentExecutionSequence } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';
import { createEntitySchemas } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableJsonObjectSchema } from '@/server/shared/zod/zod.schema';
import { NullableAgentCapabilityModelsSchema } from '@/shared/models/capability-defaults.schema';

export const AgentSchemas = createEntitySchemas(AgentEntity, {
  omitFromCreate: ['id'],
  omitFromUpdate: ['id'],
});

const AgentToolCallPermissionInputSchema = z.object({
  kind: z.enum(ToolCallPermissionKind),
  toolId: UuidSchema.nullable().optional(),
  mcpId: UuidSchema.nullable().optional(),
  skillId: UuidSchema.nullable().optional(),
  advisorAgentId: UuidSchema.nullable().optional(),
  advisorPolicy: AdvisorPolicySchema.nullable().optional(),
});

const FallbackModelIdsSchema = z.array(UuidSchema);
const RemovedTopologyFieldSchema = z
  .any()
  .refine(() => false, 'Agent cognitive topology fields were removed')
  .optional();

const AgentExecutionSequenceInputSchema = z.array(ExecutionBackendEntrySchema).refine(isValidAgentExecutionSequence, ACP_FALLBACK_UNSUPPORTED_ERROR);

export const CreateAgentSchema = AgentSchemas.create.extend({
  name: z.string().trim().min(1),
  type: z.enum(AgentType).default(AgentType.INTERNAL),
  cognitiveKind: z.enum(AgentCognitiveKind).default(AgentCognitiveKind.SYSTEM_2),
  acpCommand: z.string().nullable().optional(),
  acpArgs: z.string().nullable().optional(),
  acpEnv: z.string().nullable().optional(),
  acpOptions: NullableJsonObjectSchema,
  acpProviderId: UuidSchema.nullable().optional(),
  modelId: UuidSchema.optional(),
  fallbackModelIds: FallbackModelIdsSchema.optional(),
  executionSequence: AgentExecutionSequenceInputSchema.optional(),
  contextStrategy: z.enum(AgentContextStrategy).optional(),
  scopeType: z.enum(AgentScopeType).optional(),
  scopeProjectId: UuidSchema.nullable().optional(),
  toolCallPermissions: z.array(AgentToolCallPermissionInputSchema).optional(),
  knowledgeLabIds: z.array(UuidSchema).optional(),
  injectSkillMarkdown: z.boolean().optional(),
  generativeUiEnabled: z.boolean().optional(),
  injectKnowledgeContext: z.boolean().optional(),
  injectProjectMemory: z.boolean().optional(),
  injectUserMemory: z.boolean().optional(),
  explorationConfig: NullableAgentExplorationConfigSchema,
  capabilityModels: NullableAgentCapabilityModelsSchema,
  cognitivePolicy: RemovedTopologyFieldSchema,
  runtimeProfile: RemovedTopologyFieldSchema,
  runtimeBehaviorOverrides: RemovedTopologyFieldSchema,
  executionStrategy: RemovedTopologyFieldSchema,
  decisionModelId: RemovedTopologyFieldSchema,
  decisionMode: RemovedTopologyFieldSchema,
  decisionPolicy: RemovedTopologyFieldSchema,
});

export const UpdateAgentSchema = z
  .object({
    id: UuidSchema,
  })
  .and(
    AgentSchemas.patch
      .omit({
        id: true,
      })
      .extend({
        name: z.string().trim().min(1).optional(),
        type: z.enum(AgentType).optional(),
        cognitiveKind: z.enum(AgentCognitiveKind).optional(),
        acpCommand: z.string().nullable().optional(),
        acpArgs: z.string().nullable().optional(),
        acpEnv: z.string().nullable().optional(),
        acpOptions: NullableJsonObjectSchema,
        acpProviderId: UuidSchema.nullable().optional(),
        modelId: UuidSchema.nullable().optional(),
        fallbackModelIds: FallbackModelIdsSchema.optional(),
        executionSequence: AgentExecutionSequenceInputSchema.optional(),
        contextStrategy: z.enum(AgentContextStrategy).optional(),
        scopeType: z.enum(AgentScopeType).optional(),
        scopeProjectId: UuidSchema.nullable().optional(),
        toolCallPermissions: z.array(AgentToolCallPermissionInputSchema).optional(),
        knowledgeLabIds: z.array(UuidSchema).optional(),
        injectSkillMarkdown: z.boolean().optional(),
        generativeUiEnabled: z.boolean().optional(),
        injectKnowledgeContext: z.boolean().optional(),
        injectProjectMemory: z.boolean().optional(),
        injectUserMemory: z.boolean().optional(),
        explorationConfig: NullableAgentExplorationConfigSchema,
        capabilityModels: NullableAgentCapabilityModelsSchema,
        cognitivePolicy: RemovedTopologyFieldSchema,
        runtimeProfile: RemovedTopologyFieldSchema,
        runtimeBehaviorOverrides: RemovedTopologyFieldSchema,
        executionStrategy: RemovedTopologyFieldSchema,
        decisionModelId: RemovedTopologyFieldSchema,
        decisionMode: RemovedTopologyFieldSchema,
        decisionPolicy: RemovedTopologyFieldSchema,
      }),
  );

export const QueryAgentByIdSchema = z.object({
  id: UuidSchema,
});

export const QueryAgentsByProjectSchema = z.object({
  projectId: UuidSchema,
});

export const QueryAgentsByIdsSchema = z.object({
  ids: z.array(UuidSchema),
});

export const CopyAgentToProjectSchema = z.object({
  agentId: UuidSchema,
  targetProjectId: UuidSchema,
  selectedProjectSkillIds: z.array(UuidSchema).optional(),
});

export const DeleteAgentSchema = z.object({
  id: UuidSchema,
});

export const AgentToolCallPermissionResponseSchema = z.object({
  id: UuidSchema,
  agentId: UuidSchema,
  kind: z.enum(ToolCallPermissionKind),
  toolId: UuidSchema.nullable().optional(),
  mcpId: UuidSchema.nullable().optional(),
  skillId: UuidSchema.nullable().optional(),
  advisorAgentId: UuidSchema.nullable().optional(),
  advisorPolicy: AdvisorPolicySchema.nullable().optional(),
});

const AcpProviderRefSchema = z
  .object({
    id: UuidSchema,
    name: z.string(),
    command: z.string(),
    args: z.array(z.string()).nullable().optional(),
    envData: z.record(z.string(), z.string()).nullable().optional(),
    envKeys: z.array(z.string()).optional(),
  })
  .transform(({ envData, envKeys, ...metadata }) => ({ ...metadata, envKeys: envKeys ?? Object.keys(envData ?? {}).sort() }))
  .nullable()
  .optional();

export const AgentResponseSchema = z.object({
  id: UuidSchema,
  type: z.enum(AgentType),
  cognitiveKind: z.enum(AgentCognitiveKind).default(AgentCognitiveKind.SYSTEM_2),
  name: z.string().min(1),
  displayName: z.string().min(1).optional(),
  description: z.string().max(20_000),
  systemPrompt: z.string().nullable().optional(),
  defaultResponses: AgentDefaultResponsesSchema,
  acpCommand: z.string().nullable().optional(),
  acpArgs: z.string().nullable().optional(),
  acpEnv: z.string().nullable().optional(),
  acpOptions: NullableJsonObjectSchema,
  acpProvider: AcpProviderRefSchema,
  toolUseMode: AgentSchemas.full.shape.toolUseMode,
  skillUseMode: AgentSchemas.full.shape.skillUseMode,
  mcpUseMode: AgentSchemas.full.shape.mcpUseMode,
  toolExecutionMode: AgentSchemas.full.shape.toolExecutionMode,
  scopeType: z.enum(AgentScopeType),
  scopeProjectId: UuidSchema.nullable().optional(),
  model: ModelResponseSchema.nullable().optional(),
  fallbackModelIds: FallbackModelIdsSchema.optional(),
  fallbackModels: ModelResponseSchema.array().optional(),
  executionSequence: z.array(
    z.discriminatedUnion('type', [
      z.object({ type: z.literal('acp'), id: UuidSchema, name: z.string(), command: z.string() }),
      z.object({
        type: z.literal('model'),
        id: UuidSchema,
        name: z.string(),
        provider: z.object({ id: UuidSchema, name: z.string() }).nullable(),
      }),
    ]),
  ),
  contextStrategy: z.enum(AgentContextStrategy),
  temperature: z.number().nullable().optional(),
  topP: z.number().nullable().optional(),
  presencePenalty: z.number().nullable().optional(),
  frequencyPenalty: z.number().nullable().optional(),
  reasoningEffort: z.number().min(0).max(1).nullable().optional(),
  toolCallPermissions: AgentToolCallPermissionResponseSchema.array().optional(),
  knowledgeLabIds: z.array(UuidSchema),
  knowledgeLabs: z.array(z.object({ id: UuidSchema, name: z.string(), projectId: UuidSchema })),
  injectSkillMarkdown: z.boolean(),
  generativeUiEnabled: z.boolean(),
  injectKnowledgeContext: z.boolean(),
  injectProjectMemory: z.boolean(),
  injectUserMemory: z.boolean(),
  ioProfile: NullableAgentIoProfileSchema,
  explorationConfig: NullableAgentExplorationConfigSchema,
  capabilityModels: NullableAgentCapabilityModelsSchema,
  cognitivePolicy: RemovedTopologyFieldSchema,
  runtimeProfile: RemovedTopologyFieldSchema,
  runtimeBehaviorOverrides: RemovedTopologyFieldSchema,
  executionStrategy: RemovedTopologyFieldSchema,
  decisionModelId: RemovedTopologyFieldSchema,
  decisionMode: RemovedTopologyFieldSchema,
  decisionPolicy: RemovedTopologyFieldSchema,
  decisionModel: RemovedTopologyFieldSchema,
  copyReport: z
    .object({
      copiedPermissionCount: z.number().int().nonnegative(),
      omittedProjectPermissionCount: z.number().int().nonnegative(),
      resetFields: z.array(z.string()),
      omittedRelations: z.array(z.string()),
      remappedPermissions: z.array(z.object({ kind: z.string(), sourceId: UuidSchema, targetId: UuidSchema })).optional(),
      skillDependencies: z
        .object({
          cloned: z.array(z.object({ sourceId: UuidSchema, targetId: UuidSchema, name: z.string() })),
          reused: z.array(z.object({ sourceId: UuidSchema, targetId: UuidSchema, name: z.string() })),
          omitted: z.array(z.object({ sourceId: UuidSchema, name: z.string() })),
        })
        .optional(),
    })
    .optional(),
});

export const AgentListResponseSchema = z.array(AgentResponseSchema);

export type CreateAgentInput = z.infer<typeof CreateAgentSchema>;

export type UpdateAgentInput = z.infer<typeof UpdateAgentSchema> &
  DeepPartial<AgentEntity> & {
    id: UUID;
  };

export type QueryAgentByIdInput = z.infer<typeof QueryAgentByIdSchema>;
export type QueryAgentsByProjectInput = z.infer<typeof QueryAgentsByProjectSchema>;
export type QueryAgentsByIdsInput = z.infer<typeof QueryAgentsByIdsSchema>;
export type CopyAgentToProjectInput = z.infer<typeof CopyAgentToProjectSchema>;
export type DeleteAgentInput = z.infer<typeof DeleteAgentSchema>;
export type AgentResponse = z.infer<typeof AgentResponseSchema>;
export type AgentListResponse = z.infer<typeof AgentListResponseSchema>;
export type FullAgent = z.infer<typeof AgentSchemas.full>;
export type AgentToolCallPermissionInput = z.infer<typeof AgentToolCallPermissionInputSchema>;

function toModelResponse(model: NonNullable<AgentEntity['model']>): z.infer<typeof ModelResponseSchema> {
  return {
    id: model.id,
    name: model.name,
    interactionKind: model.interactionKind,
    supportsTools: model.supportsTools,
    supportsStreaming: model.supportsStreaming,
    contextWindow: model.contextWindow,
    inputModalities: model.inputModalities,
    outputModalities: model.outputModalities,
    openRouterId: model.openRouterId,
    pricePerMTokensIn: model.pricePerMTokensIn,
    pricePerMTokensOut: model.pricePerMTokensOut,
    pricePerMTokensCachedIn: model.pricePerMTokensCachedIn,
    provider: model.provider
      ? {
          id: model.provider.id,
          name: model.provider.name,
          billingMode: model.provider.billingMode,
        }
      : null,
  };
}

export function toAgentResponse(entity: AgentEntity): AgentResponse {
  return {
    id: entity.id,
    type: entity.type,
    cognitiveKind: entity.cognitiveKind ?? AgentCognitiveKind.SYSTEM_2,
    name: entity.name,
    description: entity.description,
    systemPrompt: entity.systemPrompt ?? null,
    defaultResponses: entity.defaultResponses ?? [],
    acpCommand: entity.acpCommand ?? null,
    acpArgs: entity.acpArgs ?? null,
    acpEnv: entity.acpEnv ?? null,
    acpOptions: entity.acpOptions ?? null,
    acpProvider: entity.acpProvider
      ? {
          id: entity.acpProvider.id,
          name: entity.acpProvider.name,
          command: entity.acpProvider.command,
          envKeys: Object.keys(entity.acpProvider.envData ?? {}).sort(),
        }
      : null,
    toolUseMode: entity.toolUseMode,
    skillUseMode: entity.skillUseMode,
    mcpUseMode: entity.mcpUseMode,
    toolExecutionMode: entity.toolExecutionMode,
    scopeType: entity.scopeType,
    scopeProjectId: entity.scopeProjectId ?? null,
    model: entity.model ? toModelResponse(entity.model) : null,
    fallbackModelIds: entity.fallbackModelIds ?? [],
    fallbackModels: entity.fallbackModels?.map((model) => toModelResponse(model)) ?? [],
    executionSequence: buildExecutionSequenceResponse(entity),
    contextStrategy: entity.contextStrategy ?? AgentContextStrategy.SLIDING_WINDOW,
    temperature: entity.temperature ?? null,
    topP: entity.topP ?? null,
    presencePenalty: entity.presencePenalty ?? null,
    frequencyPenalty: entity.frequencyPenalty ?? null,
    reasoningEffort: entity.reasoningEffort ?? null,
    injectSkillMarkdown: entity.injectSkillMarkdown ?? true,
    generativeUiEnabled: entity.generativeUiEnabled ?? true,
    injectKnowledgeContext: entity.injectKnowledgeContext ?? true,
    injectProjectMemory: entity.injectProjectMemory ?? true,
    injectUserMemory: entity.injectUserMemory ?? true,
    ioProfile: entity.ioProfile ?? null,
    explorationConfig: entity.explorationConfig ?? null,
    capabilityModels: entity.capabilityModels ?? null,
    knowledgeLabIds: entity.knowledgeLabBindings?.map((binding) => binding.labId) ?? entity.knowledgeLabIds ?? [],
    knowledgeLabs:
      entity.knowledgeLabBindings
        ?.filter((binding) => binding.lab)
        .map((binding) => ({
          id: binding.lab.id,
          name: binding.lab.name,
          projectId: binding.lab.projectId,
        })) ?? [],
    toolCallPermissions: entity.toolCallPermissions?.map((permission) => ({
      id: permission.id,
      agentId: permission.agentId,
      kind: permission.kind,
      toolId: permission.toolId ?? null,
      mcpId: permission.mcpId ?? null,
      skillId: permission.skillId ?? null,
      advisorAgentId: permission.advisorAgentId ?? null,
      advisorPolicy: permission.advisorPolicy ?? null,
    })),
    copyReport: entity.copyReport,
  };
}

export function toAgentListResponse(entities: AgentEntity[]): AgentListResponse {
  const duplicateNames = findDuplicateAgentNames(entities);
  return entities.map((entity) => ({
    ...toAgentResponse(entity),
    displayName: duplicateNames.has(entity.name.trim().toLowerCase()) ? `${entity.name} (${entity.id.slice(0, 6)})` : undefined,
  }));
}

function findDuplicateAgentNames(entities: AgentEntity[]): Set<string> {
  const counts = new Map<string, number>();
  for (const entity of entities) {
    const key = entity.name.trim().toLowerCase();
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return new Set([...counts.entries()].filter(([, count]) => count > 1).map(([name]) => name));
}

type ExecutionSequenceResponseEntry =
  | { type: 'acp'; id: UUID; name: string; command: string }
  | { type: 'model'; id: UUID; name: string; provider: { id: UUID; name: string } | null };

/**
 * Builds the execution sequence response for the client.
 *
 * NOTE: Returns `[]` both when no backends are configured AND when legacy agents
 * haven't been migrated yet. The client can distinguish these cases by checking
 * whether `model` or `acpProvider` are non-null alongside an empty `executionSequence`
 * — that indicates "legacy, not yet migrated" (transient state until next server boot).
 */
export const SpecializedAgentPreflightInputSchema = z.object({
  agentId: UuidSchema,
  engineSource: z.enum(['agent', 'conversation']),
  operationKind: z.string().max(128).optional(),
  expectedContract: z.object({ id: z.string().min(1).max(128), version: z.number().int().min(1) }).optional(),
});

export const SpecializedAgentPreflightResultSchema = z.object({
  ok: z.boolean(),
  status: z.enum(['ready', 'blocked']),
  digest: z.string(),
  diagnostics: z.array(
    z.object({
      code: z.string(),
      severity: z.enum(['error', 'warning']),
      path: z.string(),
      action: z.string(),
    }),
  ),
});

export type SpecializedAgentPreflightInput = z.infer<typeof SpecializedAgentPreflightInputSchema>;
export type SpecializedAgentPreflightResultDto = z.infer<typeof SpecializedAgentPreflightResultSchema>;

function buildExecutionSequenceResponse(entity: AgentEntity): ExecutionSequenceResponseEntry[] {
  const resolved = entity.resolvedExecutionSequence;
  if (!resolved || resolved.length === 0) return [];

  return resolved.map((entry) => {
    if (entry.type === 'acp') {
      return { type: 'acp' as const, id: entry.entity.id as UUID, name: entry.entity.name, command: entry.entity.command };
    }
    return {
      type: 'model' as const,
      id: entry.entity.id as UUID,
      name: entry.entity.name,
      provider: entry.entity.provider ? { id: entry.entity.provider.id as UUID, name: entry.entity.provider.name } : null,
    };
  });
}
