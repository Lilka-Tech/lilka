import { z } from 'zod';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';

export const CreateProjectSchema = z.object({
  name: z.string().min(1).max(100),
  emoji: z.string().max(10).optional(),
  description: z.string().max(500).optional(),
});

export const UpdateProjectSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(100).optional(),
  emoji: z.string().max(10).nullable().optional(),
  description: z.string().max(500).nullable().optional(),
});

export const LinkAgencySchema = z.object({
  projectId: z.uuid(),
  agencyId: z.uuid(),
});

export const LinkAgentSchema = z.object({
  projectId: z.uuid(),
  agentId: z.uuid(),
});

export const AddConversationSchema = z.object({
  projectId: z.uuid(),
  conversationId: z.uuid(),
});

export const RemoveConversationSchema = AddConversationSchema;
export const QueryProjectByIdInput = z.object({ id: z.uuid() });
export const MutationDeleteProjectInput = z.object({ id: z.uuid() });

export const MutationCreateProjectInput = CreateProjectSchema;
export const MutationUpdateProjectInput = UpdateProjectSchema;
export const MutationLinkAgencyInput = LinkAgencySchema;
export const MutationUnlinkAgencyInput = LinkAgencySchema;
export const MutationLinkAgentInput = LinkAgentSchema;
export const MutationUnlinkAgentInput = LinkAgentSchema;
export const MutationAddConversationInput = AddConversationSchema;
export const MutationRemoveConversationInput = RemoveConversationSchema;

export const ProjectListItemResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  emoji: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  linkedAgentIds: z.string().array(),
  linkedAgencyIds: z.string().array(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const ProjectDetailResponseSchema = ProjectListItemResponseSchema.extend({
  conversationIds: z.string().array(),
});

export const ProjectListResponseSchema = ProjectListItemResponseSchema.array();
export const DeleteProjectResponseSchema = z.object({ success: z.boolean() });

export const SaveRemoteProjectSchema = z.object({
  id: z.string(),
  name: z.string(),
  emoji: z.string().nullable(),
  description: z.string().nullable(),
  visibility: z.enum(ProjectVisibility),
  inviteCode: z.string().nullable().optional(),
  version: z.number(),
});
export const SaveRemoteProjectsInputSchema = z.array(SaveRemoteProjectSchema);

export type CreateProjectInput = z.infer<typeof CreateProjectSchema>;
export type UpdateProjectInput = z.infer<typeof UpdateProjectSchema>;
export type LinkAgencyInput = z.infer<typeof LinkAgencySchema>;
export type UnlinkAgencyInput = LinkAgencyInput;
export type LinkAgentInput = z.infer<typeof LinkAgentSchema>;
export type UnlinkAgentInput = LinkAgentInput;
export type AddConversationInput = z.infer<typeof AddConversationSchema>;
export type RemoveConversationInput = z.infer<typeof RemoveConversationSchema>;
export type ProjectListItemResponse = z.infer<typeof ProjectListItemResponseSchema>;
export type ProjectDetailResponse = z.infer<typeof ProjectDetailResponseSchema>;
