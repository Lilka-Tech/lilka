import { z } from 'zod';

export const CreateSkillSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  promptTemplate: z.string().min(1),
});

export const UpdateSkillSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  promptTemplate: z.string().min(1).optional(),
});

export type CreateSkillInput = z.infer<typeof CreateSkillSchema>;
export type UpdateSkillInput = z.infer<typeof UpdateSkillSchema>;

export const SkillSchema = CreateSkillSchema.extend({
  id: z.uuid(),
}).loose();

export type SkillDto = z.infer<typeof SkillSchema>;

export const MutationCreateSkill = {
  input: CreateSkillSchema,
  output: SkillSchema,
};

export const MutationUpdateSkill = {
  input: UpdateSkillSchema,
  output: SkillSchema,
};

export const MutationDeleteSkill = {
  input: z.string(),
  output: SkillSchema,
};

export const QuerySkills = {
  output: z.array(SkillSchema),
};

export const QuerySkillById = {
  input: z.string(),
  output: SkillSchema,
};

export const FindOnlineSkillsQuery = {
  input: z.object({ query: z.string().min(1) }),
  output: z.any(),
};

export const InstallSkillMutation = {
  input: z.object({ repo: z.string().min(1), skillName: z.string().optional() }),
  output: z.any(),
};

export const DeleteSkillFileMutation = {
  input: z.object({ id: z.string().min(1) }),
  output: z.any(),
};
