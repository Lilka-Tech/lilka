import { z } from 'zod';

export const SkillRefSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string(),
});

export const SkillGroupSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  description: z.string().nullable(),
  icon: z.string().nullable(),
  skills: z.array(SkillRefSchema),
});

export type SkillGroupDto = z.infer<typeof SkillGroupSchema>;

export const QuerySkillGroupsOutput = z.array(SkillGroupSchema);

export const CreateSkillGroupSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  icon: z.string().optional(),
});

export const UpdateSkillGroupSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  icon: z.string().optional(),
});

export const MutationDeleteSkillGroupInput = z.string();
export const MutationDeleteSkillGroupOutput = SkillGroupSchema.nullable();
