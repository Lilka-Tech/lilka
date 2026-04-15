import { z } from 'zod';

export namespace SkillGroupResponseDto {
  export const SkillRef = z.object({
    id: z.uuid(),
    name: z.string(),
    description: z.string(),
  });

  export const SkillGroupResponse = z.object({
    id: z.uuid(),
    name: z.string().min(1),
    description: z.string().nullable(),
    icon: z.string().nullable(),
    skills: z.array(SkillRef),
  });

  export const SkillGroupListResponse = z.array(SkillGroupResponse);

  export const QuerySkillGroupsOutput = SkillGroupListResponse;
  export const MutationDeleteSkillGroupOutput = SkillGroupResponse.nullable();
}

export type SkillGroupResponse = z.infer<typeof SkillGroupResponseDto.SkillGroupResponse>;
