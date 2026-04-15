import { z } from 'zod';
import { SkillResponseDto } from '../../inbound/response-dtos/skill.response-dto';

export namespace SkillDto {
  export const CreateInput = z.object({
    name: z.string().min(1),
    description: z.string().min(1),
    groupId: z.uuid().optional(),
  });

  export const UpdateInput = z.object({
    id: z.guid(),
    name: z.string().min(1).optional(),
    description: z.string().min(1).optional(),
    groupId: z.uuid().nullable().optional(),
  });

  export const CreateSkillFileInput = z.object({
    skillId: z.uuid(),
    path: z.string().min(1),
    content: z.string(),
  });

  export const UpdateSkillFileInput = z.object({
    id: z.uuid(),
    path: z.string().min(1).optional(),
    content: z.string().optional(),
  });

  export const FindOnlineSkillsInput = z.object({ query: z.string().min(1) });

  export const InstallSkillInput = z.object({
    repo: z.string().min(1),
    skillName: z.string().optional(),
  });

  export const DeleteSkillFileInput = z.object({ id: z.string().min(1) });

  export const MutationCreateSkillInput = CreateInput;
  export const MutationUpdateSkillInput = UpdateInput;
  export const MutationDeleteSkillInput = z.string();
  export const QuerySkillByIdInput = z.string();
  export const QuerySkillFilesInput = z.uuid();
  export const DeleteSkillFileByIdInput = z.uuid();
  export const FindOnlineSkillsQueryInput = FindOnlineSkillsInput;
  export const InstallSkillMutationInput = InstallSkillInput;
  export const DeleteSkillFileMutationInput = DeleteSkillFileInput;
}

export type CreateSkillInput = z.infer<typeof SkillDto.CreateInput>;
export type UpdateSkillInput = z.infer<typeof SkillDto.UpdateInput>;
export type CreateSkillFileInput = z.infer<typeof SkillDto.CreateSkillFileInput>;
export type UpdateSkillFileInput = z.infer<typeof SkillDto.UpdateSkillFileInput>;
export type QuerySkillFilesInput = z.infer<typeof SkillDto.QuerySkillFilesInput>;
export type DeleteSkillFileByIdInput = z.infer<typeof SkillDto.DeleteSkillFileByIdInput>;
export type FindOnlineSkillsQueryInput = z.infer<typeof SkillDto.FindOnlineSkillsInput>;
export type InstallSkillMutationInput = z.infer<typeof SkillDto.InstallSkillInput>;
export type DeleteSkillFileMutationInput = z.infer<typeof SkillDto.DeleteSkillFileInput>;

// tRPC re-exports: expose namespace members as top-level consts
export const CreateSkillSchema = SkillDto.CreateInput;
export const UpdateSkillSchema = SkillDto.UpdateInput;
export const CreateSkillFileSchema = SkillDto.CreateSkillFileInput;
export const UpdateSkillFileSchema = SkillDto.UpdateSkillFileInput;
export const MutationCreateSkillInput = SkillDto.MutationCreateSkillInput;
export const MutationUpdateSkillInput = SkillDto.MutationUpdateSkillInput;
export const MutationDeleteSkillInput = SkillDto.MutationDeleteSkillInput;
export const QuerySkillByIdInput = SkillDto.QuerySkillByIdInput;
export const QuerySkillFilesInput = SkillDto.QuerySkillFilesInput;
export const DeleteSkillFileByIdInput = SkillDto.DeleteSkillFileByIdInput;
export const FindOnlineSkillsQueryInput = SkillDto.FindOnlineSkillsQueryInput;
export const InstallSkillMutationInput = SkillDto.InstallSkillMutationInput;
export const DeleteSkillFileMutationInput = SkillDto.DeleteSkillFileMutationInput;

// Backward-compat output re-exports for generated tRPC clients.
export const MutationCreateSkillOutput = SkillResponseDto.MutationCreateSkillOutput;
export const MutationUpdateSkillOutput = SkillResponseDto.MutationUpdateSkillOutput;
export const MutationDeleteSkillOutput = SkillResponseDto.MutationDeleteSkillOutput;
export const QuerySkillsOutput = SkillResponseDto.QuerySkillsOutput;
export const QuerySkillByIdOutput = SkillResponseDto.QuerySkillByIdOutput;
export const QuerySkillFilesOutput = SkillResponseDto.QuerySkillFilesOutput;
export const FindOnlineSkillsQueryOutput = SkillResponseDto.FindOnlineSkillsQueryOutput;
export const InstallSkillMutationOutput = SkillResponseDto.InstallSkillMutationOutput;
export const DeleteSkillFileMutationOutput = SkillResponseDto.DeleteSkillFileMutationOutput;
export const SkillSchema = SkillResponseDto.SkillResponse;
export const SkillFileSchema = SkillResponseDto.SkillFileResponse;
export const OnlineSkillSchema = SkillResponseDto.OnlineSkillResponse;

// Backward-compat type re-exports for client consumers.
export type { SkillResponse as SkillDto } from '../../inbound/response-dtos/skill.response-dto';
export type { SkillFileResponse as SkillFileDto } from '../../inbound/response-dtos/skill.response-dto';
