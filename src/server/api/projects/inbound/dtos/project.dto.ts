import { z } from 'zod';
import { EMPTY_PROJECT_SNAPSHOT, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

export const CreateProjectInputSchema = z.object({
  name: z.string().min(1).max(100),
  emoji: z.string().nullable().optional(),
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
  emoji: z.string().nullable(),
  description: z.string().nullable(),
  visibility: z.string(),
  ownerId: z.string(),
  role: z.enum(['owner', 'admin', 'editor', 'viewer']).nullable(),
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
  displayName: z.string(),
  email: z.string(),
  joinedAt: z.string(),
});

export const ManageProjectMemberInputSchema = z.object({
  projectId: z.string(),
  userId: z.string(),
  role: z.enum(['manager', 'non_manager']),
});
export type ManageProjectMemberInput = z.infer<typeof ManageProjectMemberInputSchema>;

export const RemoveProjectMemberInputSchema = z.object({ projectId: z.string(), userId: z.string() });
export type RemoveProjectMemberInput = z.infer<typeof RemoveProjectMemberInputSchema>;

export const JoinByInviteInputSchema = z.object({
  token: z.string().min(40).max(200),
});
export type JoinByInviteInput = z.infer<typeof JoinByInviteInputSchema>;

export const DeleteProjectInputSchema = z.string();
export type DeleteProjectInput = z.infer<typeof DeleteProjectInputSchema>;

export const ProjectIdInputSchema = z.string();
export type ProjectIdInput = z.infer<typeof ProjectIdInputSchema>;

export const RevokeProjectInviteInputSchema = z.object({ projectId: z.string(), inviteId: z.string() });
export type RevokeProjectInviteInput = z.infer<typeof RevokeProjectInviteInputSchema>;

export const RotateProjectInviteInputSchema = RevokeProjectInviteInputSchema;
export type RotateProjectInviteInput = z.infer<typeof RotateProjectInviteInputSchema>;

export const ProjectInviteOutputSchema = z.object({
  id: z.string(),
  role: z.literal('non_manager'),
  expiresAt: z.string(),
  revokedAt: z.string().nullable(),
  createdAt: z.string(),
});

/** Raw token exists only in this response, immediately after owner creation/rotation. */
export const CreatedProjectInviteOutputSchema = ProjectInviteOutputSchema.extend({ token: z.string().min(1) });

export const MutationSuccessResponseSchema = z.object({
  success: z.boolean(),
});
