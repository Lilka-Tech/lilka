import { z } from 'zod';
import { serverMessage } from '@/server/shared/i18n/server-messages';
import { createEntitySchemas } from '@/server/shared/zod/entity-zod';
import { GitStatusEntity } from '../../domain/entities/git-status.entity';

export const GitStatusSchemas = createEntitySchemas(GitStatusEntity, {
  omitFromCreate: ['id'],
  omitFromUpdate: ['id'],
});

export const CurrentBranchInputSchema = z.object({ cwd: z.string() });
export const StatusInputSchema = z.object({
  cwd: z.string(),
  includeIgnoredPaths: z.boolean().optional(),
});
export const StageFileInputSchema = z.object({ cwd: z.string(), path: z.string() });
export const UnstageFileInputSchema = z.object({ cwd: z.string(), path: z.string() });

export const CurrentBranchResponseSchema = GitStatusSchemas.full.pick({ branch: true, detached: true });
export const StatusResponseSchema = GitStatusSchemas.full.omit({ id: true, cwd: true });
export const StageResponseSchema = z.object({ success: z.boolean() });
export const UnstageResponseSchema = z.object({ success: z.boolean() });

export const ProjectGitScopedInputSchema = z.object({
  projectId: z.string(),
  repositoryPath: z.string(),
});

export const ProjectGitOverviewInputSchema = z.object({
  projectId: z.string(),
});

export const ProjectGitRepositoryOverviewItemSchema = z.object({
  path: z.string(),
  name: z.string(),
  branch: z.string(),
  detached: z.boolean(),
  dirtyCount: z.number(),
  stagedCount: z.number(),
  ahead: z.number().nullable(),
  behind: z.number().nullable(),
  hasUpstream: z.boolean(),
  hasOrigin: z.boolean(),
});

export const ProjectGitOverviewResponseSchema = z.object({
  repositories: z.array(ProjectGitRepositoryOverviewItemSchema),
});

export const RepositoryBranchesResponseSchema = z.object({
  branches: z.array(z.string()),
  currentBranch: z.string(),
});

export const GitCommandResponseSchema = z.object({
  success: z.boolean(),
  output: z.string(),
});

export const CreateRepositoryBranchInputSchema = ProjectGitScopedInputSchema.extend({
  name: z.string(),
  startPoint: z.string().optional(),
});

export const CheckoutRepositoryBranchInputSchema = ProjectGitScopedInputSchema.extend({
  branch: z.string(),
});

export const PullRepositoryInputSchema = ProjectGitScopedInputSchema.extend({
  remote: z.string().optional(),
  branch: z.string().optional(),
});

export const PushRepositoryInputSchema = ProjectGitScopedInputSchema.extend({
  remote: z.string().optional(),
  branch: z.string().optional(),
  setUpstream: z.boolean().optional(),
  force: z.boolean().optional(),
  forceWithLease: z.boolean().optional(),
}).refine((data) => !(data.force && data.forceWithLease), {
  message: serverMessage('errors.git-status.chooseOnlyOneForcepushOption'),
});

export const CommitRepositoryInputSchema = ProjectGitScopedInputSchema.extend({
  message: z.string(),
});

export type CurrentBranchInput = z.infer<typeof CurrentBranchInputSchema>;
export type StatusInput = z.infer<typeof StatusInputSchema>;
export type StageFileInput = z.infer<typeof StageFileInputSchema>;
export type UnstageFileInput = z.infer<typeof UnstageFileInputSchema>;

export type CurrentBranchResponse = z.infer<typeof CurrentBranchResponseSchema>;
export type StatusResponse = z.infer<typeof StatusResponseSchema>;
export type StageResponse = z.infer<typeof StageResponseSchema>;
export type UnstageResponse = z.infer<typeof UnstageResponseSchema>;
