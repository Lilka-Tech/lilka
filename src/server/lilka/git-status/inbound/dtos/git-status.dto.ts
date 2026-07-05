import { createEntitySchemas } from 'typeorm-zod';
import { z } from 'zod';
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

export type CurrentBranchInput = z.infer<typeof CurrentBranchInputSchema>;
export type StatusInput = z.infer<typeof StatusInputSchema>;
export type StageFileInput = z.infer<typeof StageFileInputSchema>;
export type UnstageFileInput = z.infer<typeof UnstageFileInputSchema>;

export type CurrentBranchResponse = z.infer<typeof CurrentBranchResponseSchema>;
export type StatusResponse = z.infer<typeof StatusResponseSchema>;
export type StageResponse = z.infer<typeof StageResponseSchema>;
export type UnstageResponse = z.infer<typeof UnstageResponseSchema>;
