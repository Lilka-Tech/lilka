import { z } from 'zod';
import { EMPTY_PROJECT_SNAPSHOT, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

export const CreateProjectInputSchema = z.object({
  name: z.string().min(1).max(100),
  icon: z.string().nullable().optional(),
  image: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  visibility: z.enum(['private', 'shared']).default('private'),
  snapshot: ProjectSnapshotSchema.default(EMPTY_PROJECT_SNAPSHOT),
});
export type CreateProjectInput = z.infer<typeof CreateProjectInputSchema>;

export const UpdateSnapshotInputSchema = z.object({
  id: z.string(),
  version: z.number().int(),
  snapshot: ProjectSnapshotSchema,
});
export type UpdateSnapshotInput = z.infer<typeof UpdateSnapshotInputSchema>;

export const SyncProjectInputSchema = z.object({
  id: z.string(),
  version: z.number().int(),
  snapshot: ProjectSnapshotSchema,
});
export type SyncProjectInput = z.infer<typeof SyncProjectInputSchema>;

export const QueryProjectByIdInputSchema = z.string();
export type QueryProjectByIdInput = z.infer<typeof QueryProjectByIdInputSchema>;

export const ProjectOutputSchema = z.object({
  id: z.string(),
  name: z.string(),
  icon: z.string().nullable(),
  image: z.string().nullable(),
  description: z.string().nullable(),
  visibility: z.string(),
  ownerId: z.string(),
  inviteCode: z.string().nullable(),
  snapshot: z.record(z.string(), z.unknown()),
  version: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const SyncResultSchema = z.object({
  status: z.enum(['ok', 'conflict']),
  version: z.number(),
  snapshot: z.record(z.string(), z.unknown()),
});

export const ProjectMemberOutputSchema = z.object({
  id: z.string(),
  userId: z.string(),
  role: z.string(),
  joinedAt: z.string(),
});

export const JoinByInviteInputSchema = z.object({
  inviteCode: z.string().min(1),
});
export type JoinByInviteInput = z.infer<typeof JoinByInviteInputSchema>;

export const DeleteProjectInputSchema = z.string();
export type DeleteProjectInput = z.infer<typeof DeleteProjectInputSchema>;

export const MutationSuccessResponseSchema = z.object({
  success: z.boolean(),
});
