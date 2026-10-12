import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { WorktreeService } from '../../domain/services/worktree.service';
import type { CreateManagedWorktreeInput } from '../../domain/workspace-selection';
import { WorktreeMigrationSeed } from '../../outbound/seed/worktree-migration.seed';
import {
  CleanupOrphanInputSchema,
  CreateManagedWorktreeInputSchema,
  CreateProjectWorktreeInputSchema,
  DeleteProjectWorktreeInputSchema,
  DeleteProjectWorktreeResultSchema,
  ImportedLineagesResponseSchema,
  LegacyWorkspaceCleanupStatusSchema,
  ListProjectWorktreesInputSchema,
  ManagedWorktreeCleanupResultSchema,
  OpenImportedLineageInputSchema,
  OwnerWorkspaceInputSchema,
  OwnerWorkspaceResponseSchema,
  ProjectWorktreesResponseSchema,
  QueryWorkspaceChangesInputSchema,
  SetOwnerWorkspaceInputSchema,
  SetProjectWorkspaceSelectionInputSchema,
  WorkspaceChangesResponseSchema,
  WorkspaceSelectionMemberSchema,
  WorkspaceSelectionSchema,
} from '../dtos/worktree.dto';

@Router()
export class WorktreeRouter {
  constructor(
    private readonly worktrees: WorktreeService,
    private readonly migration: WorktreeMigrationSeed,
  ) {}

  @Query({ output: LegacyWorkspaceCleanupStatusSchema })
  legacyCleanupStatus() {
    return this.migration.refreshCleanupStatus();
  }

  @Query({ input: ListProjectWorktreesInputSchema, output: ProjectWorktreesResponseSchema.extend({ selection: WorkspaceSelectionSchema.nullable() }) })
  listProjectWorktrees(@Input() input: { projectId: string }) {
    return this.worktrees.listProjectWorktrees(input.projectId);
  }

  @Query({ input: ListProjectWorktreesInputSchema, output: ImportedLineagesResponseSchema })
  listImportedLineages(@Input() input: { projectId: string }) {
    return this.worktrees.listImportedLineages(input.projectId);
  }

  @Mutation({ input: OpenImportedLineageInputSchema, output: WorkspaceSelectionSchema })
  openImportedLineage(@Input() input: { projectId: string; lineageRef: string }) {
    return this.worktrees.openImportedLineage(input.projectId, input.lineageRef);
  }

  @Query({ input: OwnerWorkspaceInputSchema, output: OwnerWorkspaceResponseSchema })
  getOwnerWorkspace(@Input() input: { kind: 'conversation' | 'task'; id: string }) {
    return this.worktrees.getOwnerSelection(input);
  }

  @Mutation({ input: SetProjectWorkspaceSelectionInputSchema, output: WorkspaceSelectionSchema })
  setProjectWorkspace(@Input() input: { projectId: string; selection: Parameters<WorktreeService['setProjectSelection']>[1] }) {
    return this.worktrees.setProjectSelection(input.projectId, input.selection);
  }

  @Mutation({ input: SetOwnerWorkspaceInputSchema, output: WorkspaceSelectionSchema })
  setOwnerWorkspace(@Input() input: Parameters<WorktreeService['setOwnerSelection']>[0]) {
    return this.worktrees.setOwnerSelection(input);
  }

  @Mutation({ input: CreateManagedWorktreeInputSchema, output: WorkspaceSelectionMemberSchema })
  createManagedWorktree(@Input() input: CreateManagedWorktreeInput) {
    return this.worktrees.createManagedWorktree(input);
  }

  @Mutation({ input: CreateProjectWorktreeInputSchema, output: WorkspaceSelectionMemberSchema })
  createProjectWorktree(@Input() input: Parameters<WorktreeService['createProjectWorktree']>[0]) {
    return this.worktrees.createProjectWorktree(input);
  }

  @Query({ input: QueryWorkspaceChangesInputSchema, output: WorkspaceChangesResponseSchema })
  queryWorkspaceChanges(
    @Input() input: {
      projectId: string;
      selection: Parameters<WorktreeService['queryChanges']>[1];
      repositoryPath?: string;
      comparison?: { baseBranch: string; headBranch: string };
    },
  ) {
    return this.worktrees.queryChanges(input.projectId, input.selection, input.repositoryPath, input.comparison);
  }

  @Mutation({ input: CleanupOrphanInputSchema, output: ManagedWorktreeCleanupResultSchema })
  cleanupOrphan(@Input() input: { projectId: string; repositoryPath: string; worktreePath: string }) {
    return this.worktrees.cleanupOrphan(input.projectId, input.repositoryPath, input.worktreePath);
  }

  @Mutation({ input: DeleteProjectWorktreeInputSchema, output: DeleteProjectWorktreeResultSchema })
  deleteProjectWorktree(@Input() input: { projectId: string; repositoryPath: string; worktreePath: string; deleteBranch?: boolean }) {
    return this.worktrees.deleteProjectWorktree(input);
  }
}
