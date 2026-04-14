import { z } from 'zod';

export class SkillDtoHelper {
  static CreateSkillSchema = z.object({
    name: z.string().min(1),
    description: z.string().min(1),
    groupId: z.uuid().optional(),
  });

  static UpdateSkillSchema = z.object({
    id: z.uuid(),
    name: z.string().min(1).optional(),
    description: z.string().min(1).optional(),
    groupId: z.uuid().nullable().optional(),
  });

  // --- SkillFile DTOs ---
  static SkillFileSchema = z.object({
    id: z.uuid(),
    path: z.string(),
    content: z.string(),
  });

  static CreateSkillFileSchema = z.object({
    skillId: z.uuid(),
    path: z.string().min(1),
    content: z.string(),
  });

  static UpdateSkillFileSchema = z.object({
    id: z.uuid(),
    path: z.string().min(1).optional(),
    content: z.string().optional(),
  });

  static QuerySkillFilesInput = z.uuid();
  static QuerySkillFilesOutput = z.array(SkillDtoHelper.SkillFileSchema);

  static DeleteSkillFileByIdInput = z.uuid();

  static SkillSchema = z.object({
    id: z.uuid(),
    name: z.string(),
    description: z.string(),
    files: z.array(SkillDtoHelper.SkillFileSchema).optional(),
    groupId: z.string().nullable().optional(),
    group: z
      .object({
        id: z.uuid(),
        name: z.string(),
        description: z.string().nullable(),
        icon: z.string().nullable(),
      })
      .nullable()
      .optional(),
  });

  static MutationCreateSkillInput = SkillDtoHelper.CreateSkillSchema;
  static MutationCreateSkillOutput = SkillDtoHelper.SkillSchema;

  static MutationUpdateSkillInput = SkillDtoHelper.UpdateSkillSchema;
  static MutationUpdateSkillOutput = SkillDtoHelper.SkillSchema;

  static MutationDeleteSkillInput = z.string();
  static MutationDeleteSkillOutput = SkillDtoHelper.SkillSchema;

  static QuerySkillsOutput = z.array(SkillDtoHelper.SkillSchema);

  static QuerySkillByIdInput = z.string();
  static QuerySkillByIdOutput = SkillDtoHelper.SkillSchema;

  static OnlineSkillSchema = z.object({
    name: z.string(),
    description: z.string().optional(),
    repo: z.string(),
  });

  static FindOnlineSkillsQueryInput = z.object({ query: z.string().min(1) });
  static FindOnlineSkillsQueryOutput = z.array(SkillDtoHelper.OnlineSkillSchema);

  static InstallSkillMutationInput = z.object({
    repo: z.string().min(1),
    skillName: z.string().optional(),
  });

  static InstallSkillMutationOutput = z.object({ success: z.boolean() });

  static DeleteSkillFileMutationInput = z.object({ id: z.string().min(1) });
  static DeleteSkillFileMutationOutput = z.object({ success: z.boolean() });
}

export type CreateSkillInput = z.infer<typeof SkillDtoHelper.CreateSkillSchema>;
export type UpdateSkillInput = z.infer<typeof SkillDtoHelper.UpdateSkillSchema>;
// --- SkillFile DTOs ---
export type SkillFileDto = z.infer<typeof SkillDtoHelper.SkillFileSchema>;
export type CreateSkillFileInput = z.infer<typeof SkillDtoHelper.CreateSkillFileSchema>;
export type UpdateSkillFileInput = z.infer<typeof SkillDtoHelper.UpdateSkillFileSchema>;
export type QuerySkillFilesInput = z.infer<typeof SkillDtoHelper.QuerySkillFilesInput>;
export type QuerySkillFilesOutput = z.infer<typeof SkillDtoHelper.QuerySkillFilesOutput>;
export type DeleteSkillFileByIdInput = z.infer<typeof SkillDtoHelper.DeleteSkillFileByIdInput>;
export type SkillDto = z.infer<typeof SkillDtoHelper.SkillSchema>;
export type MutationCreateSkillInput = z.infer<typeof SkillDtoHelper.MutationCreateSkillInput>;
export type MutationCreateSkillOutput = z.infer<typeof SkillDtoHelper.MutationCreateSkillOutput>;
export type MutationUpdateSkillInput = z.infer<typeof SkillDtoHelper.MutationUpdateSkillInput>;
export type MutationUpdateSkillOutput = z.infer<typeof SkillDtoHelper.MutationUpdateSkillOutput>;
export type MutationDeleteSkillInput = z.infer<typeof SkillDtoHelper.MutationDeleteSkillInput>;
export type MutationDeleteSkillOutput = z.infer<typeof SkillDtoHelper.MutationDeleteSkillOutput>;
export type QuerySkillsOutput = z.infer<typeof SkillDtoHelper.QuerySkillsOutput>;
export type QuerySkillByIdInput = z.infer<typeof SkillDtoHelper.QuerySkillByIdInput>;
export type QuerySkillByIdOutput = z.infer<typeof SkillDtoHelper.QuerySkillByIdOutput>;
export type OnlineSkillSchema = z.infer<typeof SkillDtoHelper.OnlineSkillSchema>;
export type FindOnlineSkillsQueryInput = z.infer<typeof SkillDtoHelper.FindOnlineSkillsQueryInput>;
export type FindOnlineSkillsQueryOutput = z.infer<
  typeof SkillDtoHelper.FindOnlineSkillsQueryOutput
>;
export type InstallSkillMutationInput = z.infer<typeof SkillDtoHelper.InstallSkillMutationInput>;
export type InstallSkillMutationOutput = z.infer<typeof SkillDtoHelper.InstallSkillMutationOutput>;
export type DeleteSkillFileMutationInput = z.infer<
  typeof SkillDtoHelper.DeleteSkillFileMutationInput
>;
export type DeleteSkillFileMutationOutput = z.infer<
  typeof SkillDtoHelper.DeleteSkillFileMutationOutput
>;


// tRPC re-exports: expose Helper members as top-level consts
export const CreateSkillFileSchema = SkillDtoHelper.CreateSkillFileSchema;
export const CreateSkillSchema = SkillDtoHelper.CreateSkillSchema;
export const DeleteSkillFileByIdInput = SkillDtoHelper.DeleteSkillFileByIdInput;
export const DeleteSkillFileMutationInput = SkillDtoHelper.DeleteSkillFileMutationInput;
export const DeleteSkillFileMutationOutput = SkillDtoHelper.DeleteSkillFileMutationOutput;
export const FindOnlineSkillsQueryInput = SkillDtoHelper.FindOnlineSkillsQueryInput;
export const FindOnlineSkillsQueryOutput = SkillDtoHelper.FindOnlineSkillsQueryOutput;
export const InstallSkillMutationInput = SkillDtoHelper.InstallSkillMutationInput;
export const InstallSkillMutationOutput = SkillDtoHelper.InstallSkillMutationOutput;
export const MutationCreateSkillInput = SkillDtoHelper.MutationCreateSkillInput;
export const MutationCreateSkillOutput = SkillDtoHelper.MutationCreateSkillOutput;
export const MutationDeleteSkillInput = SkillDtoHelper.MutationDeleteSkillInput;
export const MutationDeleteSkillOutput = SkillDtoHelper.MutationDeleteSkillOutput;
export const MutationUpdateSkillInput = SkillDtoHelper.MutationUpdateSkillInput;
export const MutationUpdateSkillOutput = SkillDtoHelper.MutationUpdateSkillOutput;
export const OnlineSkillSchema = SkillDtoHelper.OnlineSkillSchema;
export const QuerySkillByIdInput = SkillDtoHelper.QuerySkillByIdInput;
export const QuerySkillByIdOutput = SkillDtoHelper.QuerySkillByIdOutput;
export const QuerySkillFilesInput = SkillDtoHelper.QuerySkillFilesInput;
export const QuerySkillFilesOutput = SkillDtoHelper.QuerySkillFilesOutput;
export const QuerySkillsOutput = SkillDtoHelper.QuerySkillsOutput;
export const SkillFileSchema = SkillDtoHelper.SkillFileSchema;
export const SkillSchema = SkillDtoHelper.SkillSchema;
export const UpdateSkillFileSchema = SkillDtoHelper.UpdateSkillFileSchema;
export const UpdateSkillSchema = SkillDtoHelper.UpdateSkillSchema;
