import { z } from 'zod';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { projectSnapshotByteLength, redactProjectSnapshotValue } from '@/server/shared/helpers/project-snapshot-security.helper';
import { ExecutionBackendEntrySchema } from '@/server/shared/types/execution-sequence';

/** The only supported project package format. Local v0 state is deliberately reset on upgrade. */
export const PROJECT_SNAPSHOT_VERSION = 3 as const;
export const PROJECT_SNAPSHOT_SCHEMA_VERSION = PROJECT_SNAPSHOT_VERSION;

const RefSchema = z.string().min(1).max(512);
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
  name: z.string().min(1).max(100),
  emoji: z.string().max(10).nullable().optional(),
  description: z.string().max(500).nullable().optional(),
  visibility: z.enum(ProjectVisibility),
  linkedAgentRefs: BoundedRefsSchema,
  linkedAgencyRefs: BoundedRefsSchema,
  remoteVersion: z.number().int().nonnegative().optional(),
  gitOrigins: z.array(ProjectGitOriginSchema).max(32).default([]),
});

/** A portable capability requirement, never a provider/model endpoint reference. */
export const ModelRequirementSnapshotSchema = z.object({
  displayName: z.string().min(1).max(200).nullable().optional(),
  supportsTools: z.boolean().default(true),
  supportsStreaming: z.boolean().default(true),
  minimumContextWindow: z.number().int().positive().nullable().optional(),
  inputModalities: z.array(z.string().max(64)).max(64).default([]),
  outputModalities: z.array(z.string().max(64)).max(64).default([]),
});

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
  /** Only files that pass local secret detection are exported. */
  files: z
    .array(z.object({ path: z.string().min(1).max(1024), content: SafeTextSchema }))
    .max(MAX_PROJECT_SNAPSHOT_NESTED_ITEMS)
    .default([]),
});

export const AgentSnapshotSchema = z
  .object({
    ref: RefSchema,
    name: z.string().min(1).max(200),
    description: z.string().max(20_000),
    emoji: z.string().max(10).nullable().optional(),
    type: z.enum(AgentType).default(AgentType.INTERNAL),
    systemPrompt: SafeTextSchema.nullable().optional(),
    toolUseMode: z.enum(AgentCapabilityMode).default(AgentCapabilityMode.DIRECT),
    skillUseMode: z.enum(AgentCapabilityMode).default(AgentCapabilityMode.DIRECT),
    mcpUseMode: z.enum(AgentCapabilityMode).default(AgentCapabilityMode.DIRECT),
    toolExecutionMode: z.enum(ToolExecutionMode).default(ToolExecutionMode.SYNC),
    modelRequirement: ModelRequirementSnapshotSchema.nullable().optional(),
    temperature: z.number().nullable().optional(),
    topP: z.number().nullable().optional(),
    presencePenalty: z.number().nullable().optional(),
    frequencyPenalty: z.number().nullable().optional(),
    reasoningEffort: z.number().nullable().optional(),
    executionSequence: z.array(ExecutionBackendEntrySchema).optional(),
    toolPermissionRefs: BoundedRefsSchema.default([]),
    mcpRefs: BoundedRefsSchema.default([]),
    skillRefs: BoundedRefsSchema.default([]),
  })
  .strict();

export const StepSnapshotSchema = z.object({
  ref: RefSchema,
  name: z.string().min(1).max(200),
  description: z.string().max(20_000).nullable().optional(),
  order: z.number().int().nonnegative(),
  stepKind: z.string().min(1).max(64),
  agentRef: RefSchema.nullable().optional(),
  subAgencyRef: RefSchema.nullable().optional(),
  allowedNextStepRefs: BoundedRefsSchema.default([]),
  maxRetries: z.number().int().nonnegative(),
  parentRef: RefSchema.nullable().optional(),
});

export const AgencySnapshotSchema = z.object({
  ref: RefSchema,
  name: z.string().min(1).max(200),
  description: z.string().max(20_000),
  emoji: z.string().max(10).nullable().optional(),
  outputFormat: z.string().max(64).nullable().optional(),
  steps: z.array(StepSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_NESTED_ITEMS).default([]),
  versions: z
    .array(
      z.object({
        version: z.number().int().nonnegative(),
        snapshotJson: z.record(z.string(), z.unknown()),
        isCurrent: z.boolean(),
      }),
    )
    .max(MAX_PROJECT_SNAPSHOT_NESTED_ITEMS)
    .default([]),
});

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
  entries: z.array(MemorySnapshotEntrySchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
  scopeSetting: z
    .object({ enabled: z.boolean(), maxContextEntries: z.number().int().positive(), config: z.record(z.string(), z.unknown()).nullable().optional() })
    .nullable()
    .optional(),
});

export const ConversationMessageSnapshotSchema = z.object({
  ref: RefSchema,
  role: z.enum(MessageRole),
  content: z.union([SafeTextSchema, z.array(z.object({ type: z.string().max(100) }).passthrough()).max(MAX_PROJECT_SNAPSHOT_NESTED_ITEMS)]),
  input: SafeTextSchema.nullable().optional(),
  output: SafeTextSchema.nullable().optional(),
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
  agencyRef: RefSchema.nullable().optional(),
  traceRef: RefSchema.nullable().optional(),
  lineageRef: RefSchema.nullable().optional(),
  revisionRef: RefSchema.nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const TaskCommentSnapshotSchema = z.object({
  ref: RefSchema,
  taskRef: RefSchema,
  lineageRef: RefSchema.nullable().optional(),
  type: z.string(),
  authorType: z.string(),
  authorName: z.string().nullable().optional(),
  body: SafeTextSchema,
  evidence: z
    .array(z.object({ kind: z.string(), ref: RefSchema, label: z.string().optional() }))
    .max(MAX_PROJECT_SNAPSHOT_NESTED_ITEMS)
    .default([]),
  createdAt: z.string(),
});
export const RevisionSnapshotSchema = z.object({
  ref: RefSchema,
  taskRef: RefSchema,
  lineageRef: RefSchema,
  attempt: z.number().int().positive().default(1),
  executionAttemptRef: RefSchema.nullable().optional(),
  baseSha: z.string(),
  headSha: z.string(),
  branch: z.string(),
  changedFiles: z.array(z.string().max(4096)).max(MAX_PROJECT_SNAPSHOT_NESTED_ITEMS).default([]),
  executionStatus: z.string(),
  reviewStatus: z.string(),
  revisionSetRef: RefSchema.nullable().optional(),
  parentRevisionRef: RefSchema.nullable().optional(),
  observedStartSha: z.string().nullable().optional(),
  validationSummary: SafeTextSchema.nullable().optional(),
  traceRef: RefSchema.nullable().optional(),
  reviewedBy: z.string().max(500).nullable().optional(),
  reviewNote: SafeTextSchema.nullable().optional(),
  reviewedAt: z.string().nullable().optional(),
  promotedAt: z.string().nullable().optional(),
  promotionError: SafeTextSchema.nullable().optional(),
  createdAt: z.string(),
});

const PortableRelativePathSchema = z
  .string()
  .max(4096)
  .refine((value) => !value.startsWith('/') && !/^[A-Za-z]:[\\/]/.test(value) && !value.split(/[\\/]/).includes('..'), {
    message: 'Workspace repository path must be relative and cannot escape the project root',
  });

export const WorkspaceBundleSnapshotSchema = z.object({
  ref: RefSchema,
  rootTaskRef: RefSchema.nullable().optional(),
  rootConversationRef: RefSchema.nullable().optional(),
  status: z.string(),
  schemaVersion: z.number().int().positive().default(1),
  retentionUntil: z.string().nullable().optional(),
  lastMeaningfulActivityAt: z.string().nullable().optional(),
});

export const WorkspaceLineageSnapshotSchema = z.object({
  ref: RefSchema,
  bundleRef: RefSchema,
  repositoryRelativePath: PortableRelativePathSchema,
  repositoryId: RefSchema.nullable().optional(),
  rootTaskRef: RefSchema.nullable().optional(),
  rootConversationRef: RefSchema.nullable().optional(),
  parentLineageRef: RefSchema.nullable().optional(),
  forkedFromRevisionRef: RefSchema.nullable().optional(),
  destinationBranch: z.string().min(1).max(1024),
  baseSha: z.string().max(512),
  continuationHeadSha: z.string().max(512),
  status: z.string(),
  promotedRevisionRef: RefSchema.nullable().optional(),
  retentionUntil: z.string().nullable().optional(),
  promotedAt: z.string().nullable().optional(),
  abandonedAt: z.string().nullable().optional(),
  lastMeaningfulActivityAt: z.string().nullable().optional(),
  promotionEligibleAt: z.string().nullable().optional(),
  pendingFeedback: z.boolean().default(false),
  promotionError: SafeTextSchema.nullable().optional(),
});

export const TaskRevisionSetSnapshotSchema = z.object({
  ref: RefSchema,
  taskRef: RefSchema,
  bundleRef: RefSchema,
  attempt: z.number().int().positive(),
  executionAttemptRef: RefSchema.nullable().optional(),
  status: z.string(),
  executionStatus: z.string().nullable().optional(),
  expectedMemberCount: z.number().int().nonnegative(),
  capturedMemberCount: z.number().int().nonnegative(),
});

export const WorkspacePromotionSnapshotSchema = z.object({
  ref: RefSchema,
  bundleRef: RefSchema,
  revisionSetRef: RefSchema,
  status: z.string(),
  error: SafeTextSchema.nullable().optional(),
  completedAt: z.string().nullable().optional(),
  members: z
    .array(
      z.object({
        ref: RefSchema,
        lineageRef: RefSchema,
        revisionRef: RefSchema,
        status: z.string(),
        promotedSha: z.string().max(512).nullable().optional(),
        error: SafeTextSchema.nullable().optional(),
        completedAt: z.string().nullable().optional(),
      }),
    )
    .max(MAX_PROJECT_SNAPSHOT_NESTED_ITEMS)
    .default([]),
});

export const ProjectSnapshotWorkspacesSchema = z.object({
  bundles: z.array(WorkspaceBundleSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS).default([]),
  lineages: z.array(WorkspaceLineageSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS).default([]),
  revisionSets: z.array(TaskRevisionSetSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS).default([]),
  promotions: z.array(WorkspacePromotionSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS).default([]),
});
export const TraceReferenceSnapshotSchema = z.object({
  ref: RefSchema,
  taskRef: RefSchema.nullable().optional(),
  conversationRef: RefSchema.nullable().optional(),
  status: z.string(),
  createdAt: z.string(),
  completedAt: z.string().nullable().optional(),
});
export const BrowserSessionSnapshotSchema = z.object({
  ref: RefSchema,
  name: z.string().max(500),
  /** Browser identity, cookies, URLs, CDP and remote-provider state never leave the source machine. */
  headless: z.boolean().default(true),
  defaultForProject: z.boolean().default(false),
  updatedAt: z.string(),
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
});
export const ImprovementSnapshotSchema = z.object({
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

const ProjectSnapshotPayloadSchema = z
  .object({
    schemaVersion: z.literal(PROJECT_SNAPSHOT_VERSION),
    meta: ProjectSnapshotMetaSchema,
    harness: z.object({
      agents: z.array(AgentSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
      agencies: z.array(AgencySnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
      commands: z.array(CommandSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS).default([]),
      mcps: z.array(SafeMcpSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
      skills: z.array(SkillSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
    }),
    memories: ProjectSnapshotMemoriesSchema,
    conversations: z.object({ items: z.array(ConversationSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS) }),
    tasks: z.object({
      items: z.array(TaskSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
      revisions: z.array(RevisionSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
      comments: z.array(TaskCommentSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
      traces: z.array(TraceReferenceSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
    }),
    workspaces: ProjectSnapshotWorkspacesSchema.default({ bundles: [], lineages: [], revisionSets: [], promotions: [] }),
    browserSessions: z.array(BrowserSessionSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
    recordings: z.array(RecordingMetadataSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
    triggers: z.array(TriggerSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
    improvements: z.array(ImprovementSnapshotSchema).max(MAX_PROJECT_SNAPSHOT_COLLECTION_ITEMS),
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

export const ProjectSnapshotSchema = z.preprocess((value) => redactProjectSnapshotValue(value), ProjectSnapshotPayloadSchema);

export type ProjectSnapshot = z.infer<typeof ProjectSnapshotSchema>;
export type ProjectSnapshotMeta = z.infer<typeof ProjectSnapshotMetaSchema>;
export type ProjectGitOrigin = z.infer<typeof ProjectGitOriginSchema>;
export type ProjectSnapshotHarness = z.infer<typeof ProjectSnapshotSchema>['harness'];
export type ProjectSnapshotMemories = z.infer<typeof ProjectSnapshotMemoriesSchema>;
export type ProjectSnapshotConversations = z.infer<typeof ProjectSnapshotSchema>['conversations'];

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
  harness: { agents: [], agencies: [], commands: [], mcps: [], skills: [] },
  memories: { entries: [], scopeSetting: null },
  conversations: { items: [] },
  tasks: { items: [], revisions: [], comments: [], traces: [] },
  workspaces: { bundles: [], lineages: [], revisionSets: [], promotions: [] },
  browserSessions: [],
  recordings: [],
  triggers: [],
  improvements: [],
};
