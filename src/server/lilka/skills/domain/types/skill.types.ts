import { z } from 'zod';
import { serverMessage } from '@/server/shared/i18n/server-messages';

export namespace SkillDto {
  /**
   * Reject names consistently used for test/junk data (`resssss`, `sk-*-loop`,
   * stray single-char entries). Keeps legitimate names like "TestSkill" or
   * "E2ESkill" working because we only block exact matches of the junk patterns.
   */
  const InvalidSkillNamePatterns: RegExp[] = [/^re+s+$/i, /^sk-.+-loop[^\w]*$/i];

  const SkillName = z
    .string()
    .trim()
    .min(3, 'Nome precisa ter pelo menos 3 caracteres')
    .refine((name) => !InvalidSkillNamePatterns.some((re) => re.test(name.trim())), {
      message: serverMessage('errors.skills.invalidSkillNameUseAMoreDescriptive'),
    });

  const SkillDescription = z
    .string()
    .min(5, 'Descrição precisa ter pelo menos 5 caracteres')
    .refine((desc) => desc.trim() !== '>' && desc.trim() !== '=>', {
      message: serverMessage('errors.skills.invalidDescription'),
    });

  export const CreateInput = z.object({
    name: SkillName,
    description: SkillDescription,
    projectId: z.uuid().optional(),
    bindToAgentId: z.uuid().optional(),
    groupId: z.uuid().optional(),
    content: z.string().optional(),
    files: z
      .array(
        z.object({
          path: z.string(),
          content: z.string(),
        }),
      )
      .optional(),
  });

  export const UpdateInput = z.object({
    id: z.uuid(),
    name: SkillName.optional(),
    description: SkillDescription.optional(),
    groupId: z.uuid().nullable().optional(),
  });

  export const QuerySkillsInput = z
    .object({
      includeInvalid: z.boolean().optional(),
      metadataOnly: z.boolean().optional(),
      projectId: z.uuid().optional(),
      includeGlobal: z.boolean().optional().default(true),
      includeReadOnly: z.boolean().optional().default(true),
    })
    .optional();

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

  export const MutationCreateSkillInput = CreateInput.extend({ projectId: z.uuid() });
  export const MutationUpdateSkillInput = UpdateInput;
  export const MutationDeleteSkillInput = z.object({ id: z.uuid() });
  export const CloneToProjectInput = z.object({
    sourceSkillId: z.uuid(),
    targetProjectId: z.uuid(),
    requestedName: SkillName.optional(),
  });
  export const QuerySkillByIdInput = z.object({ id: z.uuid() });
  export const QuerySkillFilesInput = z.object({ skillId: z.uuid() });
  export const QuerySkillUsagesInput = z.object({ skillId: z.uuid() });
  export const DeleteSkillFileByIdInput = z.object({ fileId: z.uuid() });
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

export const CreateSkillSchema = SkillDto.CreateInput;
export const QuerySkillsInput = SkillDto.QuerySkillsInput;
export type QuerySkillsInput = z.infer<typeof SkillDto.QuerySkillsInput>;
export const UpdateSkillSchema = SkillDto.UpdateInput;
export const CreateSkillFileSchema = SkillDto.CreateSkillFileInput;
export const UpdateSkillFileSchema = SkillDto.UpdateSkillFileInput;
export const MutationCreateSkillInput = SkillDto.MutationCreateSkillInput;
export const MutationUpdateSkillInput = SkillDto.MutationUpdateSkillInput;
export const MutationDeleteSkillInput = SkillDto.MutationDeleteSkillInput;
export const CloneSkillToProjectInput = SkillDto.CloneToProjectInput;
export const QuerySkillByIdInput = SkillDto.QuerySkillByIdInput;
export const QuerySkillFilesInput = SkillDto.QuerySkillFilesInput;
export const QuerySkillUsagesInput = SkillDto.QuerySkillUsagesInput;
export const DeleteSkillFileByIdInput = SkillDto.DeleteSkillFileByIdInput;
export const FindOnlineSkillsQueryInput = SkillDto.FindOnlineSkillsQueryInput;
export const InstallSkillMutationInput = SkillDto.InstallSkillMutationInput;
export const DeleteSkillFileMutationInput = SkillDto.DeleteSkillFileMutationInput;

export type SkillCreateData = z.infer<typeof SkillDto.CreateInput> & {
  /** Server-assigned immutable application identity; absent from public DTOs. */
  operationKey?: string;
  learningProvenance?: import('../services/skill-learning-provenance').SkillLearningProvenance;
  installationOrigin?: 'system' | 'downloaded' | 'local';
  promptTemplate?: string;
  originProjectId?: string | null;
  originCapabilityId?: string | null;
  clonedFromSkillId?: string | null;
  clonedFromVersion?: string | null;
  clonedAt?: Date | null;
};
export type SkillUpdateData = z.infer<typeof SkillDto.UpdateInput> & { promptTemplate?: string; installationOrigin?: 'system' | 'downloaded' | 'local' };
export type SkillFileCreateData = z.infer<typeof SkillDto.CreateSkillFileInput>;
export type SkillFileUpdateData = z.infer<typeof SkillDto.UpdateSkillFileInput>;

export const SkillRecordSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  promptTemplate: z.string().optional(),
});
export type SkillRecord = z.infer<typeof SkillRecordSchema>;

export const ManifestScriptSchema = z.object({
  name: z.string(),
  description: z.string(),
  entrypoint: z.string(),
  arguments: z.array(
    z.object({
      name: z.string(),
      type: z.string(),
      required: z.boolean(),
      description: z.string(),
    }),
  ),
});
export type ManifestScript = z.infer<typeof ManifestScriptSchema>;

export const SkillGroupCreatePayloadSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  icon: z.string().optional(),
});
export type SkillGroupCreatePayload = z.infer<typeof SkillGroupCreatePayloadSchema>;

export const SkillGroupUpdatePayloadSchema = z.object({
  name: z.string().optional(),
  description: z.string().optional(),
  icon: z.string().optional(),
});
export type SkillGroupUpdatePayload = z.infer<typeof SkillGroupUpdatePayloadSchema>;

export const SkillCatalogPageInputSchema = z.object({
  cursor: z.string().uuid().nullish(),
  limit: z.number().int().min(1).max(200).default(100),
  search: z.string().max(200).optional(),
  projectId: z.string().uuid().optional(),
  includeGlobal: z.boolean().optional(),
  includeReadOnly: z.boolean().optional(),
  includeInvalid: z.boolean().optional(),
});
