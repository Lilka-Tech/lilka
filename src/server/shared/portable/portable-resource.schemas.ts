import { z } from 'zod';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import {
  AcpProviderRequirementSchema,
  BuiltinToolRequirementSchema,
  DecisionModelRequirementSchema,
  PortableModelRequirementSchema,
} from '@/server/shared/schemas/project-snapshot.schema';
import { AdvisorPolicySchema } from '@/server/shared/types/advisor-policy';
import { PortableCognitivePolicySchema } from './cognitive-policy.schema';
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

export const PortableAgentMetadataSchema = z
  .object({
    id: PortableIdSchema,
    name: z.string().trim().min(1).max(200),
    description: z.string().max(20_000).default(''),
    // v1 predates System 1 (fast decision model) config. v2 adds decisionModelRef/mode/policy
    // to PortableAgentConfigSchema; the metadata literal itself gains no new keys.
    'lilka-schema': z.union([z.literal(1), z.literal(2)]).default(1),
    enabled: z.boolean().default(true),
  })
  .passthrough();

export const PORTABLE_AGENT_SCHEMA_VERSION = 2 as const;

export const PortableAgentConfigSchema = z
  .object({
    backendRequirements: z.array(ReferenceSchema).default([]),
    modelRequirements: z.array(ReferenceSchema).default([]),
    modelDependencies: z.array(PortableModelRequirementSchema).optional(),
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
    injectKnowledgeContext: z.boolean().optional(),
    knowledgeLabRefs: z.array(z.uuid()).max(10_000).optional(),
    contextStrategy: z.enum(AgentContextStrategy).optional(),
    agentType: z.enum(AgentType).optional(),
    executionSequence: z.array(JsonValueSchema).default([]),
    generation: z
      .object({
        temperature: z.number().nullable().optional(),
        topP: z.number().nullable().optional(),
        presencePenalty: z.number().nullable().optional(),
        frequencyPenalty: z.number().nullable().optional(),
        reasoningEffort: z.number().nullable().optional(),
      })
      .default({}),
    // v2 (System 1 / cognitive runtime): absent on v1 documents. A missing field defaults to
    // "no decision model configured", so importing a v1 agent never silently assigns a decision
    // backend (e.g. Jev) — it stays exactly as portable as before.
    executionStrategy: z.enum(ExecutionStrategy).nullable().optional(),
    decisionModelRef: ReferenceSchema.nullable().default(null),
    decisionMode: z.string().min(1).default('none'),
    decisionPolicy: JsonValueSchema.nullable().default(null),
    cognitivePolicy: PortableCognitivePolicySchema.nullable().optional(),
    decisionRequirements: z
      .array(DecisionModelRequirementSchema)
      .max(10000)
      .refine((requirements) => new Set(requirements.map((item) => item.ref)).size === requirements.length, 'Duplicate portable cognitive decision requirement')
      .optional(),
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

export const GuideAudienceSchema = z.enum(['all-project-agents', 'selected-agents']);
export const PortableGuideLoadingSchema = z.enum(['always', 'on-match', 'on-demand']);
export const PortableGuideMetadataSchema = z
  .object({
    id: PortableIdSchema,
    name: z.string().trim().min(1).max(200),
    description: z.string().max(20_000).default(''),
    'lilka-schema': z.literal(1),
    loading: PortableGuideLoadingSchema,
    audience: GuideAudienceSchema,
    'agent-ids': z.array(PortableIdSchema).default([]),
    'always-load-for-agent-ids': z.array(PortableIdSchema).default([]),
    'intent-matchers': z.array(z.string().trim().min(1).max(120)).default([]),
    'path-matchers': z.array(z.string().trim().min(1).max(500)).default([]),
    'tool-matchers': z.array(z.string().trim().min(1).max(200)).default([]),
    enabled: z.boolean().default(true),
  })
  .passthrough()
  .superRefine((value, context) => {
    if (value.audience === 'all-project-agents' && (value['agent-ids'].length || value['always-load-for-agent-ids'].length)) {
      context.addIssue({
        code: 'custom',
        message: 'All-project Guides cannot contain selected agent IDs',
      });
    }
    if (value.loading === 'on-match' && ![...value['intent-matchers'], ...value['path-matchers'], ...value['tool-matchers']].length) {
      context.addIssue({
        code: 'custom',
        message: 'On-match Guides require at least one matcher',
      });
    }
    const selected = new Set(value['agent-ids']);
    if (value['always-load-for-agent-ids'].some((id) => !selected.has(id))) {
      context.addIssue({
        code: 'custom',
        message: 'Always-load agent IDs must belong to the selected audience',
      });
    }
  });

export type PortableAgentMetadata = z.infer<typeof PortableAgentMetadataSchema>;
export type PortableAgentConfig = z.infer<typeof PortableAgentConfigSchema>;
export type PortableAgencyMetadata = z.infer<typeof PortableAgencyMetadataSchema>;
export type PortableAgencyConfig = z.infer<typeof PortableAgencyConfigSchema>;
export type PortableGuideMetadata = z.infer<typeof PortableGuideMetadataSchema>;
