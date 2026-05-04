import { t, publicProcedure } from "../trpc-instance";
import { AgencyVersionDto } from "@/server/lilka/agency-versions/domain/dtos/agency-version.dto";
import { AgencyVersionResponseDto } from "@/server/lilka/agency-versions/inbound/response-dtos/agency-version.response-dto";

export const agencyVersionRouter = t.router({
  queryVersionsByAgency: publicProcedure
    .input(AgencyVersionDto.ListByAgencyInput)
    .output(AgencyVersionResponseDto.QueryVersionsByAgencyOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  queryVersionById: publicProcedure
    .input(AgencyVersionDto.GetByIdInput)
    .output(AgencyVersionResponseDto.QueryVersionByIdOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  createVersion: publicProcedure
    .input(AgencyVersionDto.CreateInput)
    .output(AgencyVersionResponseDto.MutationCreateVersionOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  revertToVersion: publicProcedure
    .input(AgencyVersionDto.RevertInput)
    .output(AgencyVersionResponseDto.MutationRevertToVersionOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  diffVersions: publicProcedure
    .input(AgencyVersionDto.DiffInput)
    .output(AgencyVersionResponseDto.QueryDiffVersionsOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
