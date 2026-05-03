import { z } from 'zod';

export namespace ProjectMemberDto {
  export const AddMemberInput = z.object({
    projectId: z.uuid(),
    userId: z.uuid(),
    role: z.enum(['admin', 'editor', 'viewer']).default('editor'),
  });

  export const RemoveMemberInput = z.object({
    projectId: z.uuid(),
    userId: z.uuid(),
  });

  export const ChangeMemberRoleInput = z.object({
    projectId: z.uuid(),
    userId: z.uuid(),
    role: z.enum(['admin', 'editor', 'viewer']),
  });

  export const JoinByInviteCodeInput = z.object({
    inviteCode: z.string().min(1),
  });

  export const QueryProjectMembersInput = z.object({
    projectId: z.uuid(),
  });
}

export type AddMemberInput = z.infer<typeof ProjectMemberDto.AddMemberInput>;
export type RemoveMemberInput = z.infer<typeof ProjectMemberDto.RemoveMemberInput>;
export type ChangeMemberRoleInput = z.infer<typeof ProjectMemberDto.ChangeMemberRoleInput>;
export type JoinByInviteCodeInput = z.infer<typeof ProjectMemberDto.JoinByInviteCodeInput>;
export type QueryProjectMembersInput = z.infer<typeof ProjectMemberDto.QueryProjectMembersInput>;
