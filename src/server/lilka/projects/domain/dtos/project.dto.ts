import { z } from 'zod';

export namespace ProjectDto {
  export const CreateInput = z.object({
    name: z.string().min(1).max(100),
    emoji: z.string().max(10).optional(),
    description: z.string().max(500).optional(),
  });

  export const UpdateInput = z.object({
    id: z.uuid(),
    name: z.string().min(1).max(100).optional(),
    emoji: z.string().max(10).nullable().optional(),
    description: z.string().max(500).nullable().optional(),
  });

  export const LinkAgencyInput = z.object({
    projectId: z.uuid(),
    agencyId: z.uuid(),
  });

  export const UnlinkAgencyInput = z.object({
    projectId: z.uuid(),
    agencyId: z.uuid(),
  });

  export const LinkAgentInput = z.object({
    projectId: z.uuid(),
    agentId: z.uuid(),
  });

  export const UnlinkAgentInput = z.object({
    projectId: z.uuid(),
    agentId: z.uuid(),
  });

  export const AddConversationInput = z.object({
    projectId: z.uuid(),
    conversationId: z.uuid(),
  });

  export const RemoveConversationInput = z.object({
    projectId: z.uuid(),
    conversationId: z.uuid(),
  });

  export const GetByIdInput = z.object({ id: z.uuid() });
  export const DeleteInput = z.object({ id: z.uuid() });

  export const MutationCreateProjectInput = CreateInput;
  export const MutationUpdateProjectInput = UpdateInput;
  export const MutationDeleteProjectInput = DeleteInput;
  export const MutationLinkAgencyInput = LinkAgencyInput;
  export const MutationUnlinkAgencyInput = UnlinkAgencyInput;
  export const MutationLinkAgentInput = LinkAgentInput;
  export const MutationUnlinkAgentInput = UnlinkAgentInput;
  export const MutationAddConversationInput = AddConversationInput;
  export const MutationRemoveConversationInput = RemoveConversationInput;
  export const QueryProjectByIdInput = GetByIdInput;
}

export type CreateProjectInput = z.infer<typeof ProjectDto.CreateInput>;
export type UpdateProjectInput = z.infer<typeof ProjectDto.UpdateInput>;
export type LinkAgencyInput = z.infer<typeof ProjectDto.LinkAgencyInput>;
export type UnlinkAgencyInput = z.infer<typeof ProjectDto.UnlinkAgencyInput>;
export type LinkAgentInput = z.infer<typeof ProjectDto.LinkAgentInput>;
export type UnlinkAgentInput = z.infer<typeof ProjectDto.UnlinkAgentInput>;
export type AddConversationInput = z.infer<typeof ProjectDto.AddConversationInput>;
export type RemoveConversationInput = z.infer<typeof ProjectDto.RemoveConversationInput>;

export const CreateProjectSchema = ProjectDto.CreateInput;
export const UpdateProjectSchema = ProjectDto.UpdateInput;
export const MutationCreateProjectInput = ProjectDto.MutationCreateProjectInput;
export const MutationUpdateProjectInput = ProjectDto.MutationUpdateProjectInput;
export const MutationDeleteProjectInput = ProjectDto.MutationDeleteProjectInput;
export const MutationLinkAgencyInput = ProjectDto.MutationLinkAgencyInput;
export const MutationUnlinkAgencyInput = ProjectDto.MutationUnlinkAgencyInput;
export const MutationLinkAgentInput = ProjectDto.MutationLinkAgentInput;
export const MutationUnlinkAgentInput = ProjectDto.MutationUnlinkAgentInput;
export const MutationAddConversationInput = ProjectDto.MutationAddConversationInput;
export const MutationRemoveConversationInput = ProjectDto.MutationRemoveConversationInput;
export const QueryProjectByIdInput = ProjectDto.QueryProjectByIdInput;

export type ProjectCreateData = z.infer<typeof ProjectDto.CreateInput>;
export type ProjectUpdateData = z.infer<typeof ProjectDto.UpdateInput>;
