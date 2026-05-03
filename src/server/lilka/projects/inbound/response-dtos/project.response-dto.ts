import { z } from 'zod';

export namespace ProjectResponseDto {
  export const ProjectListItemResponse = z.object({
    id: z.string(),
    name: z.string(),
    emoji: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
    linkedAgentIds: z.array(z.string()),
    linkedAgencyIds: z.array(z.string()),
    createdAt: z.string(),
    updatedAt: z.string(),
  });

  export const ProjectDetailResponse = ProjectListItemResponse.extend({
    conversationIds: z.array(z.string()),
  });

  export const ProjectListResponse = z.array(ProjectListItemResponse);

  export const QueryProjectsOutput = ProjectListResponse;
  export const QueryProjectByIdOutput = ProjectDetailResponse.nullable();
  export const MutationCreateProjectOutput = ProjectDetailResponse;
  export const MutationUpdateProjectOutput = ProjectDetailResponse.nullable();
  export const MutationDeleteProjectOutput = z.object({ success: z.boolean() });
  export const MutationLinkAgentOutput = ProjectDetailResponse;
  export const MutationUnlinkAgentOutput = ProjectDetailResponse;
  export const MutationLinkAgencyOutput = ProjectDetailResponse;
  export const MutationUnlinkAgencyOutput = ProjectDetailResponse;
  export const MutationAddConversationOutput = ProjectDetailResponse;
  export const MutationRemoveConversationOutput = ProjectDetailResponse;
}

export type ProjectListItemResponse = z.infer<typeof ProjectResponseDto.ProjectListItemResponse>;
export type ProjectDetailResponse = z.infer<typeof ProjectResponseDto.ProjectDetailResponse>;
