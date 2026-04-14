import { z } from 'zod';

export class SkillGroupDtoHelper {
  static SkillRefSchema = z.object({
    id: z.uuid(),
    name: z.string(),
    description: z.string(),
  });

  static SkillGroupSchema = z.object({
    id: z.uuid(),
    name: z.string().min(1),
    description: z.string().nullable(),
    icon: z.string().nullable(),
    skills: z.array(SkillGroupDtoHelper.SkillRefSchema),
  });

  static QuerySkillGroupsOutput = z.array(SkillGroupDtoHelper.SkillGroupSchema);

  static CreateSkillGroupSchema = z.object({
    name: z.string().min(1),
    description: z.string().optional(),
    icon: z.string().optional(),
  });

  static UpdateSkillGroupSchema = z.object({
    id: z.uuid(),
    name: z.string().min(1).optional(),
    description: z.string().optional(),
    icon: z.string().optional(),
  });

  static MutationDeleteSkillGroupInput = z.string();
  static MutationDeleteSkillGroupOutput = SkillGroupDtoHelper.SkillGroupSchema.nullable();
}

export type SkillGroupDto = z.infer<typeof SkillGroupDtoHelper.SkillGroupSchema>;
export type QuerySkillGroupsOutput = z.infer<typeof SkillGroupDtoHelper.QuerySkillGroupsOutput>;
export type CreateSkillGroupInput = z.infer<typeof SkillGroupDtoHelper.CreateSkillGroupSchema>;
export type UpdateSkillGroupInput = z.infer<typeof SkillGroupDtoHelper.UpdateSkillGroupSchema>;
export type MutationDeleteSkillGroupInput = z.infer<
  typeof SkillGroupDtoHelper.MutationDeleteSkillGroupInput
>;
export type MutationDeleteSkillGroupOutput = z.infer<
  typeof SkillGroupDtoHelper.MutationDeleteSkillGroupOutput
>;


// tRPC re-exports: expose Helper members as top-level consts
export const CreateSkillGroupSchema = SkillGroupDtoHelper.CreateSkillGroupSchema;
export const MutationDeleteSkillGroupInput = SkillGroupDtoHelper.MutationDeleteSkillGroupInput;
export const MutationDeleteSkillGroupOutput = SkillGroupDtoHelper.MutationDeleteSkillGroupOutput;
export const QuerySkillGroupsOutput = SkillGroupDtoHelper.QuerySkillGroupsOutput;
export const SkillGroupSchema = SkillGroupDtoHelper.SkillGroupSchema;
export const SkillRefSchema = SkillGroupDtoHelper.SkillRefSchema;
export const UpdateSkillGroupSchema = SkillGroupDtoHelper.UpdateSkillGroupSchema;
