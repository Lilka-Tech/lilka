import { z } from 'zod';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import {
  AcpProviderRequirementSchema,
  BuiltinToolRequirementSchema,
  ModelSnapshotSchema,
  PortableModelRequirementSchema,
  ProviderSnapshotSchema,
} from '@/server/shared/schemas/project-snapshot.schema';
import { ActionSurfaceConfigSchema } from '@/server/shared/types/action-surface';
import { AdvisorPolicySchema } from '@/server/shared/types/advisor-policy';
import { DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';
import { PortableConversationProcessingPolicySchema } from './conversation-processing.schema';

export const PortableSlugSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Expected a lowercase kebab-case slug');
export const PortableIdSchema = z.string().trim().min(1).max(200);

const ReferenceSchema = z
  .string()
  .trim()
  .min(3)
  .max(300)
  .regex(/^[a-z][a-z0-9-]*:[^\s]+$/);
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
    'lilka-schema': z.union([z.literal(1), z.literal(2)]).default(1),
    enabled: z.boolean().default(true),
  })
  .passthrough();

export const PORTABLE_AGENT_SCHEMA_VERSION = 2 as const;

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
    toolRefs: z.array(ReferenceSchema).default([]),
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
    skillUseMode: z.string().min(1),
    mcpUseMode: z.string().min(1),
    toolUseMode: z.string().min(1),
    toolExecutionMode: z.string().min(1),
    injectSkillMarkdown: z.boolean().optional(),
    generativeUiEnabled: z.boolean().optional(),
    injectKnowledgeContext: z.boolean().optional(),
    injectProjectMemory: z.boolean().optional(),
    injectUserMemory: z.boolean().optional(),
    knowledgeLabRefs: z.array(z.uuid()).max(10_000).optional(),
    contextStrategy: z.enum(AgentContextStrategy).optional(),
    agentType: z.enum(AgentType).optional(),
    executionSequence: z.array(JsonValueSchema).default([]),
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
    description: z.string().min(1).max(20_000),
    'lilka-schema': z.literal(1),
    version: z.number().int().positive(),
  })
  .passthrough();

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
    entryStepId: PortableIdSchema.nullable(),
    conversationProcessing: PortableConversationProcessingPolicySchema.nullable().optional(),
    output: z.object({ path: z.string().nullable(), format: z.string().min(1) }).strict(),
    steps: z.array(
      z
        .object({
          id: PortableIdSchema,
          name: z.string().min(1),
          description: z.string().nullable().default(null),
          kind: z.string().min(1),
          agentRef: ReferenceSchema.nullable().default(null),
          subAgencyRef: ReferenceSchema.nullable().default(null),
          parentId: PortableIdSchema.nullable().default(null),
          allowedNextStepIds: z.array(PortableIdSchema).default([]),
          maxRetries: z.number().int().min(0).default(3),
          qualityGate: JsonValueSchema.optional(),
          curationStage: z.enum(['classify', 'operational', 'investigative', 'summary', 'chronicle']).nullable().optional(),
        })
        .strict(),
    ),
  })
  .strict();

export type PortableAgentMetadata = z.infer<typeof PortableAgentMetadataSchema>;
export type PortableAgentConfig = z.infer<typeof PortableAgentConfigSchema>;
export type PortableAgencyMetadata = z.infer<typeof PortableAgencyMetadataSchema>;
export type PortableAgencyConfig = z.infer<typeof PortableAgencyConfigSchema>;
