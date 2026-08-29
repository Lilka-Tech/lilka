import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { ChangeScopeFreshness, ChangeScopeOwnerKind, ChangeScopeStatus } from '../../domain/enums/change-scope.enum';

const FileChangeEntrySchema = z.object({
  repositoryId: z.string().min(1).optional(), repositoryRelativePath: z.string().optional(),
  workspaceRelativePath: z.string().optional(), path: z.string(),
  status: z.enum(['added', 'modified', 'deleted', 'renamed']),
  hunks: z.array(z.object({ oldStart: z.number(), oldCount: z.number(), newStart: z.number(), newCount: z.number(),
    lines: z.array(z.object({ type: z.enum(['+', '-', ' ']), content: z.string(), oldLineNumber: z.number().optional(), newLineNumber: z.number().optional() })) })),
  oldPath: z.string().optional(),
});

const AgencyTaskOwnerSchema = z.object({ kind: z.literal(ChangeScopeOwnerKind.AGENCY_TASK), taskId: z.string().min(1) });
const AgentRunOwnerSchema = z.object({
  kind: z.literal(ChangeScopeOwnerKind.AGENT_RUN),
  agentId: z.string().min(1),
  conversationId: z.string().min(1),
  generationRunId: z.string().min(1),
});
const UserTerminalOwnerSchema = z.object({ kind: z.literal(ChangeScopeOwnerKind.USER_TERMINAL), terminalSessionId: z.string().min(1) });

export const ChangeScopeOwnerSchema = z.discriminatedUnion('kind', [AgencyTaskOwnerSchema, AgentRunOwnerSchema, UserTerminalOwnerSchema]);

export const ChangeScopeSummarySchema = z.object({
  id: z.string().min(1),
  tigRootId: z.string().nullable(),
  owner: ChangeScopeOwnerSchema,
  label: z.string(),
  status: z.enum(ChangeScopeStatus),
  freshness: z.enum(ChangeScopeFreshness),
  statusReason: z.string().nullable(),
  pendingFeedback: z.boolean(),
  changeVersion: z.number().int().nonnegative(),
  snapshotId: z.string().nullable(),
  fileCount: z.number().int().nonnegative(),
  changedFiles: z.array(z.string()),
  repositories: z.array(
    z.object({
      id: z.string(),
      repositoryId: z.string(),
      repositoryRelativePath: z.string(),
      workspacePath: z.string().nullable().optional(),
      status: z.enum(ChangeScopeStatus),
      freshness: z.enum(ChangeScopeFreshness),
      statusReason: z.string().nullable(),
      snapshotId: z.string().nullable(),
      changeVersion: z.number().int().nonnegative(),
      fileCount: z.number().int().nonnegative(),
      changedFiles: z.array(z.string()),
    }),
  ),
  activeAgents: z.array(z.object({ agentId: z.string(), stepId: z.string().nullable(), executionId: z.string() })),
  lastMeaningfulActivityAt: z.coerce.date(),
  integrationEligibleAt: z.coerce.date().nullable(),
  integratedAt: z.coerce.date().nullable(),
  workspacePath: z.string().nullable(),
  updatedAt: z.coerce.date(),
  readOnly: z.boolean(),
});

export const QueryProjectChangeIndexSchema = z.object({ projectId: UuidSchema });
export const QueryOwnerChangeScopeSchema = z
  .object({
    projectId: UuidSchema,
    conversationId: z.string().min(1).optional(),
    taskId: z.string().min(1).optional(),
  })
  .refine((input) => Boolean(input.conversationId?.trim()) || Boolean(input.taskId?.trim()), {
    message: 'conversationId or taskId is required',
  });
export const OwnerChangeScopeResponseSchema = ChangeScopeSummarySchema.nullable();
export const ProjectChangeIndexResponseSchema = z.object({
  projectId: UuidSchema,
  sequence: z.number().int().nonnegative(),
  reconciledAt: z.coerce.date(),
  scopes: z.array(ChangeScopeSummarySchema),
});

export const QueryChangeScopeDiffSchema = z.object({ scopeId: z.string().min(1) });
export const QueryProjectPathDiffSchema = z.object({
  absolutePath: z.string().min(1),
  normalizedPath: z.string().min(1),
});
export const ProjectPathDiffResponseSchema = z.object({
  normalizedPath: z.string(),
  repositoryRelativePath: z.string(),
  source: z.enum(['working-tree', 'index', 'head-history', 'untracked', 'baseline']),
  changes: z.array(FileChangeEntrySchema),
});
export const ProjectRepositoryFileContentSchema = z.object({
  content: z.string(),
  absolutePath: z.string(),
  repositoryRoot: z.string(),
  repositoryRelativePath: z.string(),
});
export const WriteProjectRepositoryFileSchema = z.object({
  absolutePath: z.string().min(1),
  normalizedPath: z.string().min(1),
  content: z.string(),
});
export const WriteProjectRepositoryFileResponseSchema = z.object({
  absolutePath: z.string(),
});
export const ChangeScopeDiffResponseSchema = z.object({
  scopeId: z.string(),
  owner: ChangeScopeOwnerSchema,
  changeVersion: z.number().int().nonnegative(),
  snapshotId: z.string().nullable(),
  freshness: z.enum(ChangeScopeFreshness),
  pendingFeedback: z.boolean(),
  changes: z.array(FileChangeEntrySchema),
  repositories: z.array(
    z.object({
      id: z.string(),
      repositoryId: z.string(),
      repositoryRelativePath: z.string(),
      snapshotId: z.string().nullable(),
      changeVersion: z.number().int().nonnegative(),
      freshness: z.enum(ChangeScopeFreshness),
      status: z.enum(ChangeScopeStatus),
      statusReason: z.string().nullable(),
      changes: z.array(FileChangeEntrySchema),
    }),
  ),
  readOnly: z.boolean(),
});

export const SubscribeProjectChangesSchema = z.object({ projectId: UuidSchema, fromSequence: z.number().int().nonnegative().optional() });
export const SetChangeScopePendingFeedbackSchema = z.object({ scopeId: z.string().min(1), pending: z.boolean() });
export const ChangeScopeActionSchema = z.object({ scopeId: z.string().min(1) });
export const AdoptWorkspaceFileVersionSchema = z.object({
  targetScopeId: z.string().min(1),
  sourceScopeId: z.string().min(1),
  normalizedPath: z.string().min(1),
});
export const ReadScopeWorkspaceFileSchema = z.object({
  scopeId: z.string().min(1),
  normalizedPath: z.string().min(1),
});
export const WriteScopeWorkspaceFileSchema = z.object({
  scopeId: z.string().min(1),
  normalizedPath: z.string().min(1),
  content: z.string(),
});
export const ScopeWorkspaceFileContentSchema = z.object({ content: z.string() });
export const WriteScopeWorkspaceFileResponseSchema = z.object({
  scopeId: z.string(),
  changeVersion: z.number().int().nonnegative(),
});
export const ChangeScopeEventResponseSchema = z.object({
  id: z.string(),
  projectId: UuidSchema,
  scopeId: z.string(),
  sequence: z.number().int().nonnegative(),
  type: z.string(),
  payload: z.record(z.string(), z.unknown()).nullable().optional(),
  occurredAt: z.coerce.date(),
});

export type QueryProjectChangeIndexInput = z.infer<typeof QueryProjectChangeIndexSchema>;
export type QueryOwnerChangeScopeInput = z.infer<typeof QueryOwnerChangeScopeSchema>;
export type QueryChangeScopeDiffInput = z.infer<typeof QueryChangeScopeDiffSchema>;
export type QueryProjectPathDiffInput = z.infer<typeof QueryProjectPathDiffSchema>;
export type WriteProjectRepositoryFileInput = z.infer<typeof WriteProjectRepositoryFileSchema>;
export type SubscribeProjectChangesInput = z.infer<typeof SubscribeProjectChangesSchema>;
export type SetChangeScopePendingFeedbackInput = z.infer<typeof SetChangeScopePendingFeedbackSchema>;
export type ChangeScopeActionInput = z.infer<typeof ChangeScopeActionSchema>;
export type AdoptWorkspaceFileVersionInput = z.infer<typeof AdoptWorkspaceFileVersionSchema>;
export type ReadScopeWorkspaceFileInput = z.infer<typeof ReadScopeWorkspaceFileSchema>;
export type WriteScopeWorkspaceFileInput = z.infer<typeof WriteScopeWorkspaceFileSchema>;
