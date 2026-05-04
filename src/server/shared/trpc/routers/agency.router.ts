import { t, publicProcedure } from "../trpc-instance";
import { AgencyResponseDto } from "@/server/lilka/agencies/inbound/response-dtos/agency.response-dto";
import { QueryAgencyByIdInput, MutationCreateAgencyInput, MutationUpdateAgencyInput, MutationWriteAgencyOutputInput } from "@/server/lilka/agencies/domain/dtos/agency.dto";
import { z } from "zod";

export const agencyRouter = t.router({
  queryAgencies: publicProcedure
    .output(AgencyResponseDto.QueryAgenciesOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  queryAgencyById: publicProcedure
    .input(QueryAgencyByIdInput)
    .output(AgencyResponseDto.QueryAgencyByIdOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  createAgency: publicProcedure
    .input(MutationCreateAgencyInput)
    .output(AgencyResponseDto.MutationCreateAgencyOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  updateAgency: publicProcedure
    .input(MutationUpdateAgencyInput)
    .output(AgencyResponseDto.MutationUpdateAgencyOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  deleteAgency: publicProcedure
    .input(z.object({ id: z.string() }))
    .output(z.object({ success: z.boolean() }))
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  writeOutput: publicProcedure
    .input(MutationWriteAgencyOutputInput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
