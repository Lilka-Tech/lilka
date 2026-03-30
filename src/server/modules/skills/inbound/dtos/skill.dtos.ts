import { z } from 'zod';

export const CreateSkillSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  groupId: z.uuid().optional(),
});

export const UpdateSkillSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  groupId: z.uuid().nullable().optional(),
});

export type CreateSkillInput = z.infer<typeof CreateSkillSchema>;
export type UpdateSkillInput = z.infer<typeof UpdateSkillSchema>;

// --- SkillFile DTOs ---
export const SkillFileSchema = z.object({
  id: z.uuid(),
  path: z.string(),
  content: z.string(),
});

export type SkillFileDto = z.infer<typeof SkillFileSchema>;

export const CreateSkillFileSchema = z.object({
  skillId: z.uuid(),
  path: z.string().min(1),
  content: z.string(),
});
export type CreateSkillFileInput = z.infer<typeof CreateSkillFileSchema>;

export const UpdateSkillFileSchema = z.object({
  id: z.uuid(),
  path: z.string().min(1).optional(),
  content: z.string().optional(),
});
export type UpdateSkillFileInput = z.infer<typeof UpdateSkillFileSchema>;

export const QuerySkillFilesInput = z.uuid();
export const QuerySkillFilesOutput = z.array(SkillFileSchema);

export const DeleteSkillFileByIdInput = z.uuid();

export const SkillSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string(),
  files: z.array(SkillFileSchema).optional(),
  groupId: z.string().nullable().optional(),
  group: z.object({
    id: z.uuid(),
    name: z.string(),
    description: z.string().nullable(),
    icon: z.string().nullable(),
  }).nullable().optional(),
});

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
