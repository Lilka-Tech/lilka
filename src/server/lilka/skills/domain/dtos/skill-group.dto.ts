import { z } from 'zod';
import { SkillGroupResponseDto } from '../../inbound/response-dtos/skill-group.response-dto';

export namespace SkillGroupDto {
  export const CreateInput = z.object({
    name: z.string().min(1),
    description: z.string().optional(),
    icon: z.string().optional(),
  });

  export const UpdateInput = z.object({
    id: z.uuid(),
    name: z.string().min(1).optional(),
    description: z.string().optional(),
    icon: z.string().optional(),
  });

  export const MutationDeleteSkillGroupInput = z.string();
}

export type CreateSkillGroupInput = z.infer<typeof SkillGroupDto.CreateInput>;
export type UpdateSkillGroupInput = z.infer<typeof SkillGroupDto.UpdateInput>;
export type MutationDeleteSkillGroupInput = z.infer<typeof SkillGroupDto.MutationDeleteSkillGroupInput>;

// tRPC re-exports: expose namespace members as top-level consts
export const CreateSkillGroupSchema = SkillGroupDto.CreateInput;
export const UpdateSkillGroupSchema = SkillGroupDto.UpdateInput;
export const MutationDeleteSkillGroupInput = SkillGroupDto.MutationDeleteSkillGroupInput;

// Backward-compat output re-exports for generated tRPC clients.
export const QuerySkillGroupsOutput = SkillGroupResponseDto.QuerySkillGroupsOutput;
export const MutationDeleteSkillGroupOutput = SkillGroupResponseDto.MutationDeleteSkillGroupOutput;
export const SkillGroupSchema = SkillGroupResponseDto.SkillGroupResponse;
export const SkillRefSchema = SkillGroupResponseDto.SkillRef;

export type MutationDeleteSkillGroupOutput = z.infer<
  typeof SkillGroupResponseDto.MutationDeleteSkillGroupOutput
>;
export type QuerySkillGroupsOutput = z.infer<typeof SkillGroupResponseDto.QuerySkillGroupsOutput>;

// Backward-compat type re-exports for client consumers.
export type { SkillGroupResponse as SkillGroupDto } from '../../inbound/response-dtos/skill-group.response-dto';
