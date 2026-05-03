import { z } from 'zod';
import {
  ExecuteSkillCatalogScriptOutputSchema,
  InstallCatalogSkillOutputSchema,
  ReadSkillCatalogOutputSchema,
  SearchSkillCatalogOutputSchema,
} from '../../domain/dtos/skill-catalog.dto';

export namespace SkillResponseDto {
  export const SkillFileResponse = z.object({
    id: z.uuid(),
    path: z.string(),
    content: z.string(),
  });

  export const SkillGroupRef = z
    .object({
      id: z.uuid(),
      name: z.string(),
      description: z.string().nullable(),
      icon: z.string().nullable(),
    })
    .nullable()
    .optional();

  export const SkillResponse = z.object({
    id: z.uuid(),
    name: z.string(),
    description: z.string(),
    files: z.array(SkillFileResponse).optional(),
    groupId: z.string().nullable().optional(),
    group: SkillGroupRef,
  });

  export const SkillListResponse = z.array(SkillResponse);

  export const OnlineSkillResponse = z.object({
    name: z.string(),
    description: z.string().optional(),
    repo: z.string(),
  });

  export const OnlineSkillListResponse = z.array(OnlineSkillResponse);

  export const InstallSkillResponse = z.object({ success: z.boolean() });
  export const DeleteSkillFileResponse = z.object({ success: z.boolean() });

  export const MutationCreateSkillOutput = SkillResponse;
  export const MutationUpdateSkillOutput = SkillResponse;
  export const MutationDeleteSkillOutput = SkillResponse;
  export const QuerySkillsOutput = SkillListResponse;
  export const QuerySkillByIdOutput = SkillResponse;
  export const QuerySkillFilesOutput = z.array(SkillFileResponse);
  export const FindOnlineSkillsQueryOutput = OnlineSkillListResponse;
  export const InstallSkillMutationOutput = InstallSkillResponse;
  export const DeleteSkillFileMutationOutput = DeleteSkillFileResponse;
  export const SearchSkillCatalogOutput = SearchSkillCatalogOutputSchema;
  export const ReadSkillCatalogOutput = ReadSkillCatalogOutputSchema;
  export const InstallCatalogSkillOutput = InstallCatalogSkillOutputSchema;
  export const ExecuteSkillCatalogScriptOutput = ExecuteSkillCatalogScriptOutputSchema;
}

export type SkillResponse = z.infer<typeof SkillResponseDto.SkillResponse>;
export type SkillFileResponse = z.infer<typeof SkillResponseDto.SkillFileResponse>;
