import { z } from 'zod';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentCognitiveKind } from '@/server/shared/enums/agents/agent-cognitive-kind.enum';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { buildHarnessRef } from '@/server/shared/helpers/harness-ref.helper';
import { projectSnapshotByteLength, redactProjectSnapshotValue } from '@/server/shared/helpers/project-snapshot-security.helper';
import { SkillFilePathPolicy } from '@/server/shared/helpers/skill-file-path-policy';
import { PortableConversationProcessingPolicySchema } from '@/server/shared/portable/conversation-processing.schema';
import { AgentIoProfileSchema } from '@/server/shared/specialized-agents/agent-io-profile.schema';
import { ActionSurfaceConfigSchema } from '@/server/shared/types/action-surface';
import { AdvisorPolicySchema } from '@/server/shared/types/advisor-policy';
import { AgentDefaultResponsesSchema } from '@/server/shared/types/agent-default-response';
import { CustomModelRouterConfigSchema } from '@/server/shared/types/custom-model-router';
import { NullableAgentExplorationConfigSchema } from '@/server/shared/types/decision-exploration';
import { DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';
import { ExecutionBackendEntrySchema } from '@/server/shared/types/execution-sequence';
import { HookEventNameSchema } from '../hooks';
import {
  ToolArtifactV1Schema,
  ToolCompatibilitySchema,
  ToolPackArtifactV1Schema,
  ToolPermissionManifestSchema,
  ToolRefSchema,
  ToolRuntimeNameSchema,
} from './custom-tool.schema';
import { HarnessReferenceAliasesSchema } from './harness-reference-aliases.schema';
import { StepStationConfigSchema } from './station-config.schema';

const RemovedTopologyFieldSchema = z
  .any()
  .refine(() => false, 'Agent cognitive topology fields were removed')
  .optional();

/** The only supported project package format. Local v0 state is deliberately reset on upgrade. */
export const PROJECT_SNAPSHOT_VERSION = 13 as const;
export const PROJECT_SNAPSHOT_SCHEMA_VERSION = PROJECT_SNAPSHOT_VERSION;

const RefSchema = z.string().min(1).max(512);
const PortableHookRefSchema = RefSchema.refine((value) => !z.uuid().safeParse(value).success, 'Hook snapshot refs must not contain bare local IDs');
const PortableHookReferenceSchema = z
  .object({
    type: z.enum(['agent', 'agency', 'tool', 'mcp', 'script', 'retrieval', 'transform']),
    ref: PortableHookRefSchema,
  })
  .strict();
const PortableActionFailurePolicySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('continue') }).strict(),
  z.object({ kind: z.literal('stop') }).strict(),
  z
    .object({
      kind: z.literal('retry'),
      maxAttempts: z.number().int().min(1).max(10),
      delayMs: z.number().int().min(0).max(60_000),
    })
    .strict(),
  z.object({ kind: z.literal('fallback'), actionId: PortableHookRefSchema }).strict(),
]);
export const PortableProjectHookActionSchema = z
  .object({
    ref: PortableHookRefSchema,
    kind: z.enum(['agent', 'agency', 'command', 'script', 'tool', 'mcp', 'retrieval', 'transform']),
    enabled: z.boolean(),
    order: z.number().int(),
    parallel: z.boolean().default(false),
    condition: z.json().nullable(),
    reference: PortableHookReferenceSchema.nullable(),
    config: z.record(z.string(), z.json()),
    failurePolicy: PortableActionFailurePolicySchema,
  })
  .strict()
  .superRefine((action, ctx) => {
    const engineSource = action.config.engineSource;
    if (engineSource === undefined) return;
    if (action.kind !== 'agent' || (engineSource !== 'agent' && engineSource !== 'conversation')) {
      ctx.addIssue({
        code: 'custom',
        path: ['config', 'engineSource'],
        message: 'Hook action engineSource must be "agent" or "conversation" on an agent action',
      });
    }
  });
export const PortableProjectHookSchema = z
  .object({
    ref: PortableHookRefSchema,
    event: HookEventNameSchema,
    resolution: z.enum(['override', 'compose']),
    enabled: z.boolean(),
    order: z.number().int(),
    condition: z.json().nullable(),
    actions: z.array(PortableProjectHookActionSchema).max(128),
    migrationSource: z
      .object({ kind: z.string().max(120), ref: PortableHookRefSchema })
      .nullable()
      .default(null),
  })
  .strict();
export const SnapshotExecutionBackendSchema = ExecutionBackendEntrySchema.extend({ ref: RefSchema.optional() });
export function snapshotExecutionBackendRef(entry: z.infer<typeof SnapshotExecutionBackendSchema>): string {
  return entry.ref ?? buildHarnessRef(entry.type === 'acp' ? 'acp-provider' : 'model', entry.id);
}
const SnapshotRouterModelSchema = SnapshotExecutionBackendSchema.extend({
  type: z.literal('model'),
});
export const SnapshotRouterConfigSchema = CustomModelRouterConfigSchema.extend({
  candidates: z.array(SnapshotRouterModelSchema).min(1).max(20),
  decisionModel: SnapshotRouterModelSchema,
  synthesisModel: SnapshotRouterModelSchema.optional(),
});
export const MAX_PROJECT_SNAPSHOT_BYTES = 16 * 1024 * 1024;
export const MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS = 10_000;
export const MAX_PROJECT_SNAPSHOT_NESTED_ITEMS = 5_000;
const SafeTextSchema = z.string().max(512_000);
const BoundedRefsSchema = z.array(RefSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS);
const BoundedUnknownObjectSchema = z.record(z.string().max(256), z.unknown());

const GitRemoteUrlSchema = z
  .string()
  .min(1)
  .max(2048)
  .refine((value) => /^https?:\/\//.test(value) || /^git@[^:]+:.+/.test(value), { message: 'Invalid git remote URL' });

export const ProjectGitOriginSchema = z.object({
  ref: RefSchema,
  name: z.string().min(1).max(200),
  remoteUrl: GitRemoteUrlSchema,
  defaultBranch: z.string().max(256).nullable().optional(),
  source: z.enum(['auto', 'manual']).default('auto'),
  repositoryRelativePath: z.string().max(1024).nullable().optional(),
});

export const ProjectSnapshotMetaSchema = z.object({
  referenceAliases: HarnessReferenceAliasesSchema.optional(),
  name: z.string().min(1).max(100),
  emoji: z.string().max(10).nullable().optional(),
  description: z.string().max(500).nullable().optional(),
  visibility: z.enum(ProjectVisibility),
  linkedAgentRefs: BoundedRefsSchema,
  linkedAgencyRefs: BoundedRefsSchema,
  remoteVersion: z.number().int().nonnegative().optional(),
  gitOrigins: z.array(ProjectGitOriginSchema).max(32).default([]),
});

export const ProviderSnapshotSchema = z.object({
  ref: RefSchema,
  credentials: z
    .array(z.object({ id: z.uuid(), name: z.string().trim().min(1).max(200) }).strict())
    .max(100)
    .default([]),
  name: z.string().min(1).max(100),
  baseUrl: z.string().url().max(2048),
  billingMode: z.enum(ProviderBillingMode).default(ProviderBillingMode.UNKNOWN),
  authFields: z
    .array(
      z.object({
        target: z.enum(['header', 'query', 'body']),
        name: z.string().min(1).max(200),
        prefix: z.string().max(200).nullable().optional(),
      }),
    )
    .max(64)
    .default([]),
});

export const ModelSnapshotSchema = z.object({
  ref: RefSchema,
  executionSequence: z.array(SnapshotExecutionBackendSchema).nullable().optional(),
  routerConfig: SnapshotRouterConfigSchema.nullable().optional(),
  providerRef: RefSchema,
  name: z.string().min(1).max(200),
  interactionKind: z.enum(['generative', 'choice', 'embedding', 'transcription', 'media']).default('generative'),
  supportsTools: z.boolean().default(true),
  supportsStreaming: z.boolean().default(true),
  contextWindow: z.number().int().positive().nullable().optional(),
  inputModalities: z.array(z.string().max(64)).max(64).default([]),
  outputModalities: z.array(z.string().max(64)).max(64).default([]),
  remoteId: z.string().max(500).nullable().optional(),
  pricePerMTokensIn: z.number().nonnegative().nullable().optional(),
  pricePerMTokensOut: z.number().nonnegative().nullable().optional(),
  pricePerMTokensCachedIn: z.number().nonnegative().nullable().optional(),
});

/** A portable requirement identifies a model without exporting an installation's endpoint or authentication. */
export const PortableModelRequirementSchema = z
  .object({
    ref: RefSchema,
    name: z.string().min(1).max(200),
    providerName: z.string().min(1).max(200),
    remoteId: z.string().max(500).nullable().optional(),
  })
  .strict();

export const BuiltinToolRequirementSchema = z.object({ ref: RefSchema, name: z.string().min(1).max(200) }).strict();

/** A local ACP must be selected explicitly; launch configuration is never portable. */
export const AcpProviderRequirementSchema = z
  .object({
    ref: RefSchema.refine(
      (ref) => ref.startsWith('acp-provider:') && z.uuid().safeParse(ref.slice('acp-provider:'.length)).success,
      'Invalid ACP requirement ref',
    ),
    name: z.string().min(1).max(200),
    registryId: z
      .string()
      .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/)
      .optional(),
  })
  .strict();

export const SafeMcpSnapshotSchema = z.object({
  ref: RefSchema,
  name: z.string().min(1).max(200),
  tools: z
    .array(
      z.object({
        name: z.string().min(1).max(200),
        description: z.string().max(20_000),
        parametersSchema: BoundedUnknownObjectSchema.optional(),
      }),
    )
    .max(MAX_PROJECT_SNAPSHOT_NESTED_ITEMS)
    .default([]),
});

export const SkillSnapshotSchema = z.object({
  ref: RefSchema,
  name: z.string().min(1).max(200),
  description: z.string().max(20_000),
  clonedFrom: z
    .object({
      sourceSkillId: z.string().uuid(),
      version: z.string().max(200).nullable().optional(),
      clonedAt: z.string().datetime().nullable().optional(),
    })
    .nullable()
    .optional(),
  /** Only files that pass local secret detection are exported. */
  files: z
    .array(
      z.object({
        path: z
          .string()
          .min(1)
          .max(1024)
          .superRefine((path, ctx) => {
            try {
              SkillFilePathPolicy.assertSkillFilePath(path);
            } catch (error) {
              ctx.addIssue({
                code: 'custom',
                message: error instanceof Error ? error.message : 'Invalid skill file path',
              });
            }
          }),
        content: SafeTextSchema,
      }),
    )
    .max(MAX_PROJECT_SNAPSHOT_NESTED_ITEMS)
    .default([])
    .superRefine((files, ctx) => {
      const seen = new Set<string>();
      for (const [index, file] of files.entries()) {
        const identity = file.path
          .replace(/\\/g, '/')
          .split('/')
          .filter((segment) => segment && segment !== '.')
          .join('/')
          .toLowerCase();
        if (seen.has(identity))
          ctx.addIssue({
            code: 'custom',
            path: [index, 'path'],
            message: 'Conflicting skill file path',
          });
        seen.add(identity);
      }
    }),
});

/** Portable requirement only: native plugin bytes, local paths and secrets are intentionally excluded. */
export const PluginRequirementSnapshotSchema = z
  .object({
    ref: RefSchema,
    format: z.enum(['codex', 'claude']),
    version: z.string().min(1).max(100),
    digest: z.string().regex(/^[a-f0-9]{64}$/i),
    source: z
      .discriminatedUnion('type', [
        z.object({
          type: z.literal('marketplace'),
          listingId: z.string().min(1).max(200),
        }),
        z.object({
          type: z.literal('git'),
          catalogId: z.string().min(1).max(200),
          commit: z.string().regex(/^[a-f0-9]{40}$/),
        }),
        z.object({ type: z.literal('local-import') }),
      ])
      .nullable(),
    componentRefs: BoundedRefsSchema.default([]),
    bindings: z
      .array(z.object({ agentRef: RefSchema, componentRef: RefSchema }))
      .max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS)
      .default([]),
    resolved: z.boolean().default(false),
  })
  .strict();

const MarketplaceToolRequirementSchema = z
  .object({
    delivery: z.literal('marketplace'),
    ref: ToolRefSchema,
    name: z.string().min(1).max(200),
    runtimeName: ToolRuntimeNameSchema,
    description: z.string().max(20_000),
    version: z.string().min(1).max(100),
    digest: z.string().regex(/^[a-f0-9]{64}$/i),
    catalog: z.enum(['public', 'paid']),
    listingId: z.string().min(1).max(500),
    permissions: ToolPermissionManifestSchema,
    compatibility: ToolCompatibilitySchema,
    packRef: ToolRefSchema.nullable().optional(),
  })
  .strict();
export const CustomToolSnapshotSchema = z.union([
  z.object({ delivery: z.literal('embedded'), artifact: ToolArtifactV1Schema }).strict(),
  MarketplaceToolRequirementSchema,
]);
export const CustomToolPackSnapshotSchema = z.union([
  z
    .object({
      delivery: z.literal('embedded'),
      artifact: ToolPackArtifactV1Schema,
    })
    .strict(),
  z
    .object({
      delivery: z.literal('marketplace'),
      ref: ToolRefSchema,
      name: z.string().min(1).max(200),
      description: z.string().max(20_000),
      version: z.string().min(1).max(100),
      digest: z.string().regex(/^[a-f0-9]{64}$/i),
      catalog: z.enum(['public', 'paid']),
      listingId: z.string().min(1).max(500),
      permissions: ToolPermissionManifestSchema,
      compatibility: ToolCompatibilitySchema,
    })
    .strict(),
]);

export const AgentSnapshotSchema = z
  .object({
    ref: RefSchema,
    name: z.string().min(1).max(200),
    description: z.string().max(20_000).optional().default(''),
    type: z.enum(AgentType).default(AgentType.INTERNAL),
    cognitiveKind: z.enum(AgentCognitiveKind).default(AgentCognitiveKind.SYSTEM_2),
    explorationConfig: NullableAgentExplorationConfigSchema,
    systemPrompt: SafeTextSchema.nullable().optional(),
    defaultResponses: AgentDefaultResponsesSchema.default([]),
    toolUseMode: z.enum(AgentCapabilityMode).default(AgentCapabilityMode.DISCOVERY),
    skillUseMode: z.enum(AgentCapabilityMode).default(AgentCapabilityMode.DISCOVERY),
    mcpUseMode: z.enum(AgentCapabilityMode).default(AgentCapabilityMode.DISCOVERY),
    toolExecutionMode: z.enum(ToolExecutionMode).default(ToolExecutionMode.SYNC),
    injectSkillMarkdown: z.boolean().optional(),
    generativeUiEnabled: z.boolean().optional(),
    injectKnowledgeContext: z.boolean().optional(),
    injectProjectMemory: z.boolean().optional(),
    injectUserMemory: z.boolean().optional(),
    knowledgeLabRefs: z.array(z.uuid()).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS).optional(),
    contextStrategy: z.enum(AgentContextStrategy).optional(),
    modelRef: RefSchema.nullable().optional(),
    generationModelRef: RefSchema.nullable().optional(),
    temperature: z.number().nullable().optional(),
    topP: z.number().nullable().optional(),
    presencePenalty: z.number().nullable().optional(),
    frequencyPenalty: z.number().nullable().optional(),
    reasoningEffort: z.number().nullable().optional(),
    ioProfile: AgentIoProfileSchema.superRefine((profile, ctx) => {
      if (profile.response?.source.toolRef && z.uuid().safeParse(profile.response.source.toolRef).success) {
        ctx.addIssue({
          code: 'custom',
          path: ['response', 'source', 'toolRef'],
          message: 'Agent ioProfile toolRef must not contain bare local IDs',
        });
      }
      for (const [index, req] of (profile.integrationRequirements ?? []).entries()) {
        if (z.uuid().safeParse(req.ref).success) {
          ctx.addIssue({
            code: 'custom',
            path: ['integrationRequirements', index, 'ref'],
            message: 'Agent ioProfile integration requirement ref must not contain bare local IDs',
          });
        }
      }
    })
      .nullable()
      .optional(),
    executionSequence: z.array(SnapshotExecutionBackendSchema).optional(),
    actionSurface: ActionSurfaceConfigSchema.nullable().optional(),
    decisionGraph: DecisionGraphV1Schema.nullable().optional(),
    toolPermissionRefs: BoundedRefsSchema.default([]),
    advisorBindings: z
      .array(
        z
          .object({
            agentRef: RefSchema,
            policy: AdvisorPolicySchema.nullable().optional(),
          })
          .strict(),
      )
      .max(100)
      .optional(),
    mcpRefs: BoundedRefsSchema.default([]),
    skillRefs: BoundedRefsSchema.default([]),
    executionStrategy: RemovedTopologyFieldSchema,
    decisionModelRef: RemovedTopologyFieldSchema,
    decisionMode: RemovedTopologyFieldSchema,
    decisionPolicy: RemovedTopologyFieldSchema,
    cognitivePolicy: RemovedTopologyFieldSchema,
    runtimeProfile: RemovedTopologyFieldSchema,
    runtimeBehaviorOverrides: RemovedTopologyFieldSchema,
  })
  .strict();

export const StepSnapshotSchema = z
  .object({
    ref: RefSchema,
    name: z.string().min(1).max(200),
    description: z.string().max(20_000).nullable().optional(),
    stepKind: z.string().min(1).max(64),
    curationStage: z.enum(['classify', 'operational', 'investigative', 'summary', 'chronicle']).nullable().optional(),
    agentRef: RefSchema.nullable().optional(),
    subAgencyRef: RefSchema.nullable().optional(),
    allowedNextStepRefs: BoundedRefsSchema.default([]),
    maxRetries: z.number().int().nonnegative(),
    stationConfig: StepStationConfigSchema.nullable().optional(),
    parentRef: RefSchema.nullable().optional(),
  })
  .strict();

export const AgencySnapshotSchema = z
  .object({
    ref: RefSchema,
    name: z.string().min(1).max(200),
    description: z.string().max(20_000),
    outputFormat: z.string().max(64).nullable().optional(),
    entryStepRef: RefSchema.nullable(),
    continuousLoop: z.boolean().optional(),
    conversationProcessing: PortableConversationProcessingPolicySchema.nullable().optional(),
    steps: z.array(StepSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_NESTED_ITEMS).default([]),
  })
  .strict();

export const CommandSnapshotSchema = z
  .object({
    ref: RefSchema,
    name: z.string().min(1).max(200),
    description: z.string().max(20_000),
    inputTemplate: SafeTextSchema.nullable().optional(),
  })
  .strict();

export const MemorySnapshotEntrySchema = z.object({
  ref: RefSchema,
  title: z.string().max(500),
  content: SafeTextSchema,
  tags: z.array(z.string().max(100)).max(100).nullable().optional(),
  active: z.boolean(),
  source: z.string().max(500).nullable().optional(),
  updatedAt: z.string(),
});
export const ProjectSnapshotMemoriesSchema = z.object({
  profile: z
    .object({
      content: SafeTextSchema,
      active: z.boolean(),
      version: z.number().int().positive(),
      source: z.string().max(500).nullable().optional(),
      updatedAt: z.string(),
    })
    .nullable(),
  entries: z.array(MemorySnapshotEntrySchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
  scopeSetting: z
    .object({
      enabled: z.boolean(),
      maxContextEntries: z.number().int().positive(),
      config: z.record(z.string(), z.unknown()).nullable().optional(),
    })
    .nullable()
    .optional(),
});

export const ConversationMessageSnapshotSchema = z.object({
  ref: RefSchema,
  role: z.enum(MessageRole),
  content: z.union([SafeTextSchema, z.array(z.object({ type: z.string().max(100) }).passthrough()).max(MAX_PROJECT_SNAPSHOT_NESTED_ITEMS)]),
  input: SafeTextSchema.nullable().optional(),
  output: SafeTextSchema.nullable().optional(),
  /**
   * Embedded, frozen authorship for this message. Optional and additive: older
   * packages omit it. `authorId` is a stable, installation-local or account id;
   * `authorName` is the display name captured at send time. No avatar/photo.
   */
  authorId: z.string().max(512).nullable().optional(),
  authorName: z.string().max(200).nullable().optional(),
  /**
   * Portable record of the streamed assistant activity for this message,
   * including `tool-call`/`tool-result`/`tool-error` parts. Optional and
   * additive: older packages omit it. Values are secret-redacted and
   * credential-bearing keys sanitized before export.
   */
  streamParts: z
    .array(z.object({ type: z.string().max(100) }).passthrough())
    .max(MAX_PROJECT_SNAPSHOT_NESTED_ITEMS)
    .nullable()
    .optional(),
  createdAt: z.string(),
});
export const ConversationSnapshotSchema = z.object({
  ref: RefSchema,
  title: z.string().max(500),
  kind: z.enum(ConversationKind),
  surface: z.enum(ConversationSurface),
  targetRef: RefSchema.nullable().optional(),
  targetName: z.string().max(500).nullable().optional(),
  pinned: z.boolean().optional(),
  updatedAt: z.string(),
  messages: z.array(ConversationMessageSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_NESTED_ITEMS),
});

export const TaskSnapshotSchema = z.object({
  ref: RefSchema,
  type: z.string(),
  status: z.enum([TaskStatus.COMPLETED, TaskStatus.FAILED, TaskStatus.CANCELLED]),
  input: SafeTextSchema.nullable().optional(),
  output: SafeTextSchema.nullable().optional(),
  /** Embedded, frozen authorship for the task originator. Optional/additive; no avatar/photo. */
  authorId: z.string().max(512).nullable().optional(),
  authorName: z.string().max(200).nullable().optional(),
  agencyRef: RefSchema.nullable().optional(),
  traceRef: RefSchema.nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const TaskCommentSnapshotSchema = z.object({
  ref: RefSchema,
  taskRef: RefSchema,
  stepRef: RefSchema.nullable().optional(),
  attempt: z.number().int().positive().nullable().optional(),
  authorType: z.string(),
  authorName: z.string().nullable().optional(),
  body: SafeTextSchema,
  evidence: z
    .array(
      z.object({
        kind: z.string(),
        ref: RefSchema,
        label: z.string().optional(),
      }),
    )
    .max(MAX_PROJECT_SNAPSHOT_NESTED_ITEMS)
    .default([]),
  executionScope: z
    .object({
      agencyRef: RefSchema.nullable(),
      stepVisitId: z.string().nullable(),
      invocationPath: z.array(
        z.object({
          agencyRef: RefSchema,
          agencyName: z.string(),
          wrapperStepRef: RefSchema,
          wrapperStepName: z.string(),
          wrapperVisitId: z.string(),
          wrapperAttempt: z.number().int().positive(),
        }),
      ),
    })
    .nullable()
    .optional(),
  createdAt: z.string(),
});
export const TraceReferenceSnapshotSchema = z.object({
  ref: RefSchema,
  taskRef: RefSchema.nullable().optional(),
  conversationRef: RefSchema.nullable().optional(),
  status: z.string(),
  createdAt: z.string(),
  completedAt: z.string().nullable().optional(),
  /**
   * Portable, read-only record of the execution activity for this trace:
   * ordered execution events (tool calls, model calls, lifecycle) with
   * secret-redacted payloads. Optional and additive; historical only — a
   * recipient never resumes execution from this content.
   */
  content: z
    .array(
      z.object({
        sequence: z.number().int().nonnegative().optional(),
        type: z.string().max(200),
        status: z.string().max(100).nullable().optional(),
        toolCallId: z.string().max(200).nullable().optional(),
        occurredAt: z.string(),
        payload: z.record(z.string().max(256), z.unknown()).nullable().optional(),
      }),
    )
    .max(MAX_PROJECT_SNAPSHOT_NESTED_ITEMS)
    .nullable()
    .optional(),
});
export const RecordingMetadataSnapshotSchema = z.object({
  ref: RefSchema,
  name: z.string().max(500),
  filename: z.string().max(500),
  durationMs: z.number().nonnegative(),
  fileSize: z.number().nonnegative(),
  sources: z
    .array(z.object({ type: z.string(), label: z.string() }))
    .max(MAX_PROJECT_SNAPSHOT_NESTED_ITEMS)
    .default([]),
  createdAt: z.string(),
});
export const TriggerSnapshotSchema = z.object({
  ref: RefSchema,
  type: z.string(),
  name: z.string().nullable().optional(),
  agencyRef: RefSchema.nullable().optional(),
  agentRef: RefSchema.nullable().optional(),
  sourceAgencyRef: RefSchema.nullable().optional(),
  conversationRef: RefSchema.nullable().optional(),
  isActive: z.boolean(),
  folderPath: SafeTextSchema.nullable().optional(),
  watchForAdditions: z.boolean().default(true),
  watchForModifications: z.boolean().default(false),
  filePattern: z.string().nullable().optional(),
  cronExpression: z.string().nullable().optional(),
  timezone: z.string().nullable().optional(),
  resumePrompt: SafeTextSchema.nullable().optional(),
  runOnce: z.boolean().default(false),
  idleDuration: z.string().nullable().optional(),
  packSlug: z.string().nullable().optional(),
  packScope: z.enum(['project', 'user']).nullable().optional(),
  packTriggerSlug: z.string().nullable().optional(),
  targetKind: z.enum(['agency', 'agent', 'conversation', 'eval']).nullable().optional(),
  evalAction: z.enum(['run_suite', 'run_regression_suites', 'consolidate_signals']).nullable().optional(),
  evalSuiteSlug: z.string().nullable().optional(),
  evalOptionsJson: z.string().nullable().optional(),
});
export const EvalProposalSnapshotSchema = z.object({
  ref: RefSchema,
  targetType: z.string(),
  targetRef: RefSchema.nullable().optional(),
  title: z.string(),
  rationale: SafeTextSchema.nullable().optional(),
  proposedChange: z.record(z.string(), z.unknown()).nullable().optional(),
  validationPlan: SafeTextSchema.nullable().optional(),
  riskAssessment: SafeTextSchema.nullable().optional(),
  status: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const PortableWorkspacePathSchema = z
  .string()
  .max(1024)
  .refine((value) => !pathLikeAbsolute(value) && !value.split(/[\\/]/).includes('..'), 'Workspace path must be portable');
function pathLikeAbsolute(value: string): boolean {
  return value.startsWith('/') || /^[A-Za-z]:[\\/]/.test(value);
}
export const ProjectSnapshotWorkspacesSchema = z
  .object({
    bundles: z
      .array(
        z.object({
          ref: RefSchema,
          status: z.string().max(64),
          schemaVersion: z.number().int().positive(),
          trust: z.enum(['untrusted', 'trusted']).default('untrusted'),
          reviewStatus: z.enum(['pending', 'approved', 'rejected']).default('pending'),
        }),
      )
      .max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS)
      .default([]),
    lineages: z
      .array(
        z.object({
          ref: RefSchema,
          bundleRef: RefSchema,
          repositoryRelativePath: PortableWorkspacePathSchema,
          destinationBranch: z.string().max(256),
          baseSha: z.string().max(512),
          continuationHeadSha: z.string().max(512),
          status: z.string(),
          pendingFeedback: z.boolean(),
          trust: z.enum(['untrusted', 'trusted']).default('untrusted'),
          reviewStatus: z.enum(['pending', 'approved', 'rejected']).default('pending'),
        }),
      )
      .max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS)
      .default([]),
    revisionSets: z
      .array(
        z.object({
          ref: RefSchema,
          bundleRef: RefSchema,
          status: z.string().max(64),
          revisions: z
            .array(
              z.object({
                repositoryRelativePath: PortableWorkspacePathSchema,
                baseSha: z.string().max(512),
                headSha: z.string().max(512),
              }),
            )
            .max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
          trust: z.enum(['untrusted', 'trusted']).default('untrusted'),
          reviewStatus: z.enum(['pending', 'approved', 'rejected']).default('pending'),
        }),
      )
      .max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS)
      .default([]),
    promotions: z
      .array(
        z.object({
          ref: RefSchema,
          lineageRef: RefSchema,
          revisionSetRef: RefSchema,
          destinationBranch: z.string().max(256),
          promotedSha: z.string().max(512).nullable(),
          status: z.string().max(64),
          trust: z.enum(['untrusted', 'trusted']).default('untrusted'),
          reviewStatus: z.enum(['pending', 'approved', 'rejected']).default('pending'),
        }),
      )
      .max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS)
      .default([]),
  })
  .default({ bundles: [], lineages: [], revisionSets: [], promotions: [] });

const HarnessV4Schema = z.object({
  providers: z.array(ProviderSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS).default([]),
  models: z.array(ModelSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS).default([]),
  modelRequirements: z.array(PortableModelRequirementSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS).optional(),
  builtinToolRequirements: z.array(BuiltinToolRequirementSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS).optional(),
  agents: z.array(AgentSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
  agencies: z.array(AgencySnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
  commands: z.array(CommandSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS).default([]),
  mcps: z.array(SafeMcpSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
  skills: z.array(SkillSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
});
const HarnessV5Schema = HarnessV4Schema.extend({
  hooks: z.array(PortableProjectHookSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS).optional(),
  acpProviders: z
    .array(AcpProviderRequirementSchema)
    .max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS)
    .refine((items) => new Set(items.map((item) => item.ref)).size === items.length, 'Duplicate ACP requirement ref')
    .optional(),
  decisionModels: RemovedTopologyFieldSchema,
  plugins: z.array(PluginRequirementSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS).default([]),
  tools: z.array(CustomToolSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS).default([]),
  toolPacks: z.array(CustomToolPackSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS).default([]),
});
const HarnessCurrentSchema = HarnessV5Schema;

const snapshotBody = {
  meta: ProjectSnapshotMetaSchema,
  memories: ProjectSnapshotMemoriesSchema,
  conversations: z.object({
    items: z.array(ConversationSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
  }),
  tasks: z.object({
    items: z.array(TaskSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
    comments: z.array(TaskCommentSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
    traces: z.array(TraceReferenceSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
  }),
  recordings: z.array(RecordingMetadataSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
  triggers: z.array(TriggerSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
  evalProposals: z.array(EvalProposalSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
  workspaces: ProjectSnapshotWorkspacesSchema,
} as const;

export const ProjectSnapshotV5Schema = z
  .object({
    schemaVersion: z.literal(PROJECT_SNAPSHOT_VERSION),
    harness: HarnessCurrentSchema,
    ...snapshotBody,
  })
  .strict()
  .superRefine((snapshot, context) => {
    if (projectSnapshotByteLength(snapshot) > MAX_PROJECT_SNAPSHOT_BYTES) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Project snapshot exceeds the ${MAX_PROJECT_SNAPSHOT_BYTES}-byte limit`,
      });
    }
  });

export const ProjectSnapshotSchema = z.preprocess((value) => redactProjectSnapshotValue(value), ProjectSnapshotV5Schema);

export type ProjectSnapshot = z.infer<typeof ProjectSnapshotSchema>;
export type ProjectSnapshotMeta = z.infer<typeof ProjectSnapshotMetaSchema>;
export type ProjectGitOrigin = z.infer<typeof ProjectGitOriginSchema>;
export type ProjectSnapshotHarness = z.infer<typeof ProjectSnapshotSchema>['harness'];
export type ProjectSnapshotMemories = z.infer<typeof ProjectSnapshotMemoriesSchema>;
export type ProjectSnapshotConversations = z.infer<typeof ProjectSnapshotSchema>['conversations'];
export type PortableProjectHook = z.infer<typeof PortableProjectHookSchema>;

export interface ProjectHookImportDiagnostic {
  hookRef: string;
  actionRef: string | null;
  code: 'HOOK_REFERENCE_UNAVAILABLE' | 'SYSTEM_ONE_REMOVED_REVIEW_REQUIRED';
  reference: string;
}

export function reconcilePortableProjectHooks(
  current: PortableProjectHook[],
  incoming: PortableProjectHook[],
  availableRefs: ReadonlySet<string>,
): {
  hooks: PortableProjectHook[];
  diagnostics: ProjectHookImportDiagnostic[];
} {
  const diagnostics: ProjectHookImportDiagnostic[] = [];
  const reconciled = incoming.map((hook) => {
    const copy = structuredClone(hook);
    const hasDecisionGate =
      portableConditionUsesDecision(hook.condition) ||
      hook.actions.some((action) => portableConditionUsesDecision(action.condition) || portableConditionUsesDecision(action.config.condition));
    if (hasDecisionGate) {
      // An imported condition must never silently depend on a removed external decision engine.
      copy.enabled = false;
      diagnostics.push({
        hookRef: hook.ref,
        actionRef: null,
        code: 'SYSTEM_ONE_REMOVED_REVIEW_REQUIRED',
        reference: 'decision.*',
      });
    }
    copy.actions = hook.actions.map((action) => {
      if (!action.reference || availableRefs.has(action.reference.ref)) return structuredClone(action);
      diagnostics.push({
        hookRef: hook.ref,
        actionRef: action.ref,
        code: 'HOOK_REFERENCE_UNAVAILABLE',
        reference: action.reference.ref,
      });
      return { ...structuredClone(action), enabled: false };
    });
    return copy;
  });
  const byRef = new Map(current.map((hook) => [hook.ref, structuredClone(hook)]));
  for (const hook of reconciled) byRef.set(hook.ref, hook);
  return {
    hooks: [...byRef.values()].sort((left, right) => left.order - right.order || left.ref.localeCompare(right.ref)),
    diagnostics,
  };
}

function portableConditionUsesDecision(condition: unknown): boolean {
  if (!condition || typeof condition !== 'object' || Array.isArray(condition)) return false;
  const node = condition as Record<string, unknown>;
  if (typeof node.path === 'string' && node.path.startsWith('decision.')) return true;
  if (node.op === 'not') return portableConditionUsesDecision(node.condition);
  if ((node.op === 'all' || node.op === 'any') && Array.isArray(node.conditions)) return node.conditions.some(portableConditionUsesDecision);
  return false;
}

export const EMPTY_PROJECT_SNAPSHOT: ProjectSnapshot = {
  schemaVersion: PROJECT_SNAPSHOT_VERSION,
  meta: {
    name: 'Untitled',
    emoji: null,
    description: null,
    visibility: ProjectVisibility.PRIVATE,
    linkedAgentRefs: [],
    linkedAgencyRefs: [],
    gitOrigins: [],
  },
  harness: {
    hooks: [],
    providers: [],
    models: [],
    agents: [],
    agencies: [],
    commands: [],
    mcps: [],
    skills: [],
    plugins: [],
    tools: [],
    toolPacks: [],
  },
  memories: { profile: null, entries: [], scopeSetting: null },
  conversations: { items: [] },
  tasks: { items: [], comments: [], traces: [] },
  recordings: [],
  triggers: [],
  evalProposals: [],
  workspaces: { bundles: [], lineages: [], revisionSets: [], promotions: [] },
};
