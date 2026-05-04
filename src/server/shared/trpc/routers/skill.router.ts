import { t, publicProcedure } from "../trpc-instance";
import { QuerySkillsInput, QuerySkillByIdInput, FindOnlineSkillsQueryInput, MutationCreateSkillInput, MutationUpdateSkillInput, MutationDeleteSkillInput, InstallSkillMutationInput, DeleteSkillFileMutationInput, QuerySkillFilesInput, CreateSkillFileSchema, UpdateSkillFileSchema, DeleteSkillFileByIdInput } from "@/server/lilka/skills/domain/dtos/skill.dto";
import { SkillResponseDto } from "@/server/lilka/skills/inbound/response-dtos/skill.response-dto";
import { SearchSkillCatalogInputSchema, ReadSkillCatalogInputSchema, InstallCatalogSkillInputSchema, ExecuteSkillCatalogScriptInputSchema } from "@/server/lilka/skills/domain/dtos/skill-catalog.dto";

export const skillRouter = t.router({
  querySkills: publicProcedure
    .input(QuerySkillsInput)
    .output(SkillResponseDto.QuerySkillsOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  querySkillById: publicProcedure
    .input(QuerySkillByIdInput)
    .output(SkillResponseDto.QuerySkillByIdOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  findOnlineSkills: publicProcedure
    .input(FindOnlineSkillsQueryInput)
    .output(SkillResponseDto.FindOnlineSkillsQueryOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  searchSkillCatalog: publicProcedure
    .input(SearchSkillCatalogInputSchema)
    .output(SkillResponseDto.SearchSkillCatalogOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  readSkillCatalogFile: publicProcedure
    .input(ReadSkillCatalogInputSchema)
    .output(SkillResponseDto.ReadSkillCatalogOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  installCatalogSkill: publicProcedure
    .input(InstallCatalogSkillInputSchema)
    .output(SkillResponseDto.InstallCatalogSkillOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  executeSkillCatalogScript: publicProcedure
    .input(ExecuteSkillCatalogScriptInputSchema)
    .output(SkillResponseDto.ExecuteSkillCatalogScriptOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  createSkill: publicProcedure
    .input(MutationCreateSkillInput)
    .output(SkillResponseDto.MutationCreateSkillOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  updateSkill: publicProcedure
    .input(MutationUpdateSkillInput)
    .output(SkillResponseDto.MutationUpdateSkillOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  deleteSkill: publicProcedure
    .input(MutationDeleteSkillInput)
    .output(SkillResponseDto.MutationDeleteSkillOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  installSkill: publicProcedure
    .input(InstallSkillMutationInput)
    .output(SkillResponseDto.InstallSkillMutationOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  deleteSkillFile: publicProcedure
    .input(DeleteSkillFileMutationInput)
    .output(SkillResponseDto.DeleteSkillFileMutationOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  querySkillFiles: publicProcedure
    .input(QuerySkillFilesInput)
    .output(SkillResponseDto.QuerySkillFilesOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  createSkillFile: publicProcedure
    .input(CreateSkillFileSchema)
    .output(SkillResponseDto.SkillFileResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  updateSkillFile: publicProcedure
    .input(UpdateSkillFileSchema)
    .output(SkillResponseDto.SkillFileResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  deleteSkillFileById: publicProcedure
    .input(DeleteSkillFileByIdInput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
