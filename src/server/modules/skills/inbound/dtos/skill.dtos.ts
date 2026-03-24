import { z } from 'zod';

export const CreateSkillSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  promptTemplate: z.string().min(1),
});

export const UpdateSkillSchema = z.object({
  id: z.uuid(),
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

export const MutationCreateSkillInput = CreateSkillSchema;
export const MutationCreateSkillOutput = SkillSchema;

export const MutationUpdateSkillInput = UpdateSkillSchema;
export const MutationUpdateSkillOutput = SkillSchema;

export const MutationDeleteSkillInput = z.string();
export const MutationDeleteSkillOutput = SkillSchema;

export const QuerySkillsOutput = z.array(SkillSchema);

export const QuerySkillByIdInput = z.string();
export const QuerySkillByIdOutput = SkillSchema;

export const OnlineSkillSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  repo: z.string(),
});

export const FindOnlineSkillsQueryInput = z.object({ query: z.string().min(1) });
export const FindOnlineSkillsQueryOutput = z.array(OnlineSkillSchema);

export const InstallSkillMutationInput = z.object({
  repo: z.string().min(1),
  skillName: z.string().optional(),
});

export const InstallSkillMutationOutput = z.object({ success: z.boolean() });

export const DeleteSkillFileMutationInput = z.object({ id: z.string().min(1) });
export const DeleteSkillFileMutationOutput = z.object({ success: z.boolean() });
