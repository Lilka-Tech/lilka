import { z } from 'zod';

export namespace ProjectMemberResponseDto {
  export const ProjectMemberItemResponse = z.object({
    id: z.string(),
    projectId: z.string(),
    userId: z.string(),
    role: z.string(),
    joinedAt: z.string(),
  });

  export const ProjectMemberListResponse = z.array(ProjectMemberItemResponse);

  export const QueryProjectMembersOutput = ProjectMemberListResponse;
  export const MutationAddMemberOutput = ProjectMemberItemResponse;
  export const MutationRemoveMemberOutput = z.object({ success: z.boolean() });
  export const MutationChangeMemberRoleOutput = ProjectMemberItemResponse;
}

export type ProjectMemberItemResponse = z.infer<typeof ProjectMemberResponseDto.ProjectMemberItemResponse>;
