import { z } from 'zod';
import { AgentCognitiveKind } from '@/server/shared/enums/agents/agent-cognitive-kind.enum';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import {
  AcpProviderRequirementSchema,
  BuiltinToolRequirementSchema,
  ModelSnapshotSchema,
  PortableModelRequirementSchema,
  ProviderSnapshotSchema,
} from '@/server/shared/schemas/project-snapshot.schema';
import { StepStationConfigSchema } from '@/server/shared/schemas/station-config.schema';
import { ActionSurfaceConfigSchema } from '@/server/shared/types/action-surface';
import { AdvisorPolicySchema } from '@/server/shared/types/advisor-policy';
import { NullableAgentExplorationConfigSchema } from '@/server/shared/types/decision-exploration';
import { DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';
import { NullableAgentCapabilityModelsSchema } from '@/shared/models/capability-defaults.schema';
import { PortableConversationProcessingPolicySchema } from './conversation-processing.schema';

export const PortableSlugSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*(?:_[0-9]+)?$/, 'Expected a lowercase kebab-case slug');
export const PortableIdSchema = z.string().trim().min(1).max(200);

const ReferenceSchema = z
  .string()
  .trim()
  .min(3)
  .max(300)
  .regex(/^[a-z][a-z0-9-]*:[^\s]+$/);
/** Accepts both canonical `tool:...` references and DotAgents `<pack>/<slug>` tool identifiers. */
const ToolReferenceSchema = z
  .string()
  .trim()
  .min(2)
  .max(300)
  .regex(/^(?:[a-z][a-z0-9-]*:[^\s]+|[a-z0-9][a-z0-9_-]*\/[a-z0-9][a-z0-9_.-]*)$/);
const JsonValueSchema: z.ZodType<unknown> = z.lazy(() =>
  z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(JsonValueSchema), z.record(z.string(), JsonValueSchema)]),
);
const RemovedTopologyFieldSchema = z
  .any()
  .refine(() => false, 'Agent cognitive topology fields were removed')
  .optional();

export const PortableAgentMetadataSchema = z
  .object({
    id: PortableIdSchema,
    name: z.string().trim().min(1).max(200),
    description: z.string().max(20_000).default(''),
    enabled: z.boolean().default(true),
  })
  .passthrough();

export const PORTABLE_AGENT_SCHEMA_VERSION = 3 as const;

export const PortableAgentConfigSchema = z
  .object({
    backendRequirements: z.array(ReferenceSchema).default([]),
    modelRequirements: z.array(ReferenceSchema).default([]),
    generationModelRef: ReferenceSchema.nullable().optional(),
    modelDependencies: z.array(PortableModelRequirementSchema).optional(),
    modelDefinitions: z.array(ModelSnapshotSchema).optional(),
    providerDependencies: z.array(ProviderSnapshotSchema).optional(),
    acpDependencies: z.array(AcpProviderRequirementSchema).optional(),
    builtinToolDependencies: z.array(BuiltinToolRequirementSchema).optional(),
    skillRefs: z.array(ReferenceSchema).default([]),
    mcpRefs: z.array(ReferenceSchema).default([]),
    toolRefs: z.array(ToolReferenceSchema).default([]),
    advisorBindings: z
      .array(
        z
          .object({
            agentRef: ReferenceSchema,
            policy: AdvisorPolicySchema.nullable().optional(),
          })
          .strict(),
      )
      .max(100)
      .optional(),
    skillUseMode: z.string().min(1).default('progressive'),
    mcpUseMode: z.string().min(1).default('progressive'),
    toolUseMode: z.string().min(1).default('progressive'),
    toolExecutionMode: z.string().min(1).default('sync'),
    injectSkillMarkdown: z.boolean().optional(),
    generativeUiEnabled: z.boolean().optional(),
    injectKnowledgeContext: z.boolean().optional(),
    injectProjectMemory: z.boolean().optional(),
    injectUserMemory: z.boolean().optional(),
    knowledgeLabRefs: z.array(z.uuid()).max(10_000).optional(),
    contextStrategy: z.enum(AgentContextStrategy).optional(),
    agentType: z.enum(AgentType).optional(),
    cognitiveKind: z.enum(AgentCognitiveKind).default(AgentCognitiveKind.SYSTEM_2),
    explorationConfig: NullableAgentExplorationConfigSchema,
    executionSequence: z.array(JsonValueSchema).default([]),
    hookPack: z.string().trim().min(1).nullable().optional(),
    supportModel: z.string().trim().min(1).nullable().optional(),
    capabilityModels: NullableAgentCapabilityModelsSchema,
    decisionGraph: DecisionGraphV1Schema.nullable().optional(),
    actionSurface: ActionSurfaceConfigSchema.nullable().optional(),
    generation: z
      .object({
        temperature: z.number().nullable().optional(),
        topP: z.number().nullable().optional(),
        presencePenalty: z.number().nullable().optional(),
        frequencyPenalty: z.number().nullable().optional(),
        reasoningEffort: z.number().nullable().optional(),
      })
      .default({}),
    executionStrategy: RemovedTopologyFieldSchema,
    decisionModelRef: RemovedTopologyFieldSchema,
    decisionMode: RemovedTopologyFieldSchema,
    decisionPolicy: RemovedTopologyFieldSchema,
    cognitivePolicy: RemovedTopologyFieldSchema,
    decisionRequirements: RemovedTopologyFieldSchema,
  })
  .strict();

export const PortableAgencyMetadataSchema = z
  .object({
    id: PortableIdSchema,
    name: z.string().trim().min(1).max(200),
    description: z.string().max(20_000).default(''),
    version: z.number().int().positive().default(1),
  })
  .passthrough();

export const PortableAgencyStepSchema = z
  .object({
    id: PortableIdSchema,
    name: z.string().min(1),
    description: z.string().nullable().default(null),
    kind: z.string().min(1).default('normal'),
    agentRef: ReferenceSchema.nullable().default(null),
    subAgencyRef: ReferenceSchema.nullable().default(null),
    parentId: PortableIdSchema.nullable().default(null),
    allowedNextStepIds: z.array(PortableIdSchema).default([]),
    maxRetries: z.number().int().min(0).default(3),
    stationConfig: StepStationConfigSchema.nullable().optional(),
    qualityGate: JsonValueSchema.optional(),
    curationStage: z.enum(['classify', 'operational', 'investigative', 'summary', 'chronicle']).nullable().optional(),
  })
  .strict();

export const PortableAgencyConfigSchema = z
  .object({
    versions: z
      .array(
        z.object({
          version: z.number().int().nonnegative(),
          snapshotJson: z.record(z.string(), z.unknown()),
          isCurrent: z.boolean(),
        }),
      )
      .optional(),
    entryStepId: PortableIdSchema.nullable().default(null),
    continuousLoop: z.boolean().optional(),
    conversationProcessing: PortableConversationProcessingPolicySchema.nullable().optional(),
    output: z
      .object({ path: z.string().nullable().default(null), format: z.string().min(1).default('md') })
      .strict()
      .default({ path: null, format: 'md' }),
    steps: z.array(PortableAgencyStepSchema).default([]),
  })
  .strict();

export type PortableAgentMetadata = z.infer<typeof PortableAgentMetadataSchema>;
export type PortableAgentConfig = z.infer<typeof PortableAgentConfigSchema>;
export type PortableAgencyMetadata = z.infer<typeof PortableAgencyMetadataSchema>;
export type PortableAgencyConfig = z.infer<typeof PortableAgencyConfigSchema>;
