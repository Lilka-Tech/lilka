import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

export const WorkspaceSelectionMemberSchema = z.object({
  repositoryPath: z.string().min(1),
  repositoryRelativePath: z.string(),
  worktreePath: z.string().min(1),
  branch: z.string(),
  detached: z.boolean(),
  managed: z.boolean(),
  baseBranch: z.string().optional(),
  baseSha: z.string().optional(),
  createdAt: z.string().optional(),
});

export const WorkspaceSelectionSchema = z.object({ version: z.literal(1), members: z.array(WorkspaceSelectionMemberSchema).min(1) });
export const WorkspaceRequestSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('current') }),
  z.object({
    mode: z.literal('isolated'),
    baseBranches: z.record(z.string(), z.string().min(1)).optional(),
    branchNames: z.record(z.string(), z.string().min(1)).optional(),
  }),
]);
export const WorktreeAssignmentSchema = z.object({ kind: z.enum(['conversation', 'task']), id: z.string(), label: z.string() });
export const WorktreeDescriptorSchema = WorkspaceSelectionMemberSchema.extend({
  isMain: z.boolean(),
  assignedTo: z.array(WorktreeAssignmentSchema),
  /** True when the checkout has no uncommitted changes and no commits missing from a remote. */
  clean: z.boolean().optional(),
});
export const ListProjectWorktreesInputSchema = z.object({ projectId: UuidSchema });
export const OpenImportedLineageInputSchema = ListProjectWorktreesInputSchema.extend({ lineageRef: z.string().min(1).max(512) });
export const ImportedLineagesResponseSchema = z.array(
  z.object({
    ref: z.string(),
    repositoryRelativePath: z.string(),
    destinationBranch: z.string(),
    headSha: z.string(),
    reviewed: z.boolean(),
  }),
);
export const ProjectWorktreesResponseSchema = z.object({
  repositories: z.array(
    z.object({ repositoryPath: z.string(), repositoryRelativePath: z.string(), branches: z.array(z.string()), worktrees: z.array(WorktreeDescriptorSchema) }),
  ),
  workspacePath: z.string(),
});
export const SetProjectWorkspaceSelectionInputSchema = z.object({ projectId: UuidSchema, selection: WorkspaceSelectionSchema });
export const OwnerWorkspaceInputSchema = z.object({ kind: z.enum(['conversation', 'task']), id: z.string().min(1) });
export const OwnerWorkspaceResponseSchema = WorkspaceSelectionSchema.nullable();
export const SetOwnerWorkspaceInputSchema = OwnerWorkspaceInputSchema.extend({ selection: WorkspaceSelectionSchema });
export const CreateManagedWorktreeInputSchema = z.object({
  projectId: UuidSchema,
  ownerKind: z.enum(['conversation', 'task']),
  ownerId: z.string().min(1),
  repositoryPath: z.string().min(1),
  baseBranch: z.string().min(1),
  branchName: z.string().min(1).optional(),
});
export const CreateProjectWorktreeInputSchema = z.object({
  projectId: UuidSchema,
  repositoryPath: z.string().min(1),
  baseBranch: z.string().min(1),
  /** Optional branch name for the new worktree. When omitted, one is derived from the base branch. */
  branchName: z.string().min(1).optional(),
});
export const BranchComparisonSchema = z.object({
  baseBranch: z.string().min(1),
  headBranch: z.string().min(1),
  mode: z.enum(['direct', 'merge-base']).optional(),
  includeWorkingTree: z.boolean().optional(),
});
export const QueryWorkspaceChangesInputSchema = z.object({
  comparison: BranchComparisonSchema.optional(),
  projectId: UuidSchema,
  selection: WorkspaceSelectionSchema.optional(),
  repositoryPath: z.string().min(1).optional(),
});
export const LegacyWorkspaceCleanupStatusSchema = z.object({
  complete: z.boolean(),
  candidates: z.array(
    z.object({ path: z.string(), repositoryPath: z.string().nullable(), state: z.enum(['clean', 'dirty', 'conflicted', 'in-use', 'unavailable']) }),
  ),
  blockers: z.array(z.object({ path: z.string(), repositoryPath: z.string().nullable(), state: z.enum(['dirty', 'conflicted', 'in-use', 'unavailable']) })),
});
export const FileChangeEntrySchema = z.object({
  repositoryId: z.string().optional(),
  repositoryRelativePath: z.string().optional(),
  workspaceRelativePath: z.string().optional(),
  changeArea: z.enum(['staged', 'unstaged', 'untracked', 'mixed']).optional(),
  path: z.string(),
  status: z.enum(['added', 'modified', 'deleted', 'renamed']),
  oldPath: z.string().optional(),
  hunks: z.array(
    z.object({
      oldStart: z.number(),
      oldCount: z.number(),
      newStart: z.number(),
      newCount: z.number(),
      lines: z.array(
        z.object({ type: z.enum(['+', '-', ' ']), content: z.string(), oldLineNumber: z.number().optional(), newLineNumber: z.number().optional() }),
      ),
    }),
  ),
});
export const WorkspaceChangesResponseSchema = z.object({ changes: z.array(FileChangeEntrySchema) });
export const CleanupOrphanInputSchema = z.object({ projectId: UuidSchema, repositoryPath: z.string().min(1), worktreePath: z.string().min(1) });
export const DeleteProjectWorktreeInputSchema = z.object({
  projectId: UuidSchema,
  repositoryPath: z.string().min(1),
  worktreePath: z.string().min(1),
  /** Also delete the local branch checked out in the worktree (default true). */
  deleteBranch: z.boolean().optional(),
});
export const DeleteProjectWorktreeResultSchema = z.object({
  repositoryPath: z.string(),
  worktreePath: z.string(),
  branch: z.string(),
  branchDeleted: z.boolean(),
});
export const ManagedWorktreeCleanupResultSchema = z.object({
  repositoryPath: z.string(),
  worktreePath: z.string(),
  branch: z.string(),
  outcome: z.enum(['removed', 'preserved']),
  reason: z.enum(['dirty', 'conflicted', 'locked', 'unpublished', 'legacy', 'unavailable', 'outside-managed-root']).optional(),
});
