import { t, publicProcedure } from "../trpc-instance";
import { QueryExportInput, MutationImportPackageInput, MutationValidatePackageInput } from "@/server/lilka/packages/domain/dtos/package.dto";
import { PackageResponseDto } from "@/server/lilka/packages/inbound/response-dtos/package.response-dto";

export const packageRouter = t.router({
  exportAgency: publicProcedure
    .input(QueryExportInput)
    .output(PackageResponseDto.QueryExportResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  exportAgent: publicProcedure
    .input(QueryExportInput)
    .output(PackageResponseDto.QueryExportResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  exportSkill: publicProcedure
    .input(QueryExportInput)
    .output(PackageResponseDto.QueryExportResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  importPackage: publicProcedure
    .input(MutationImportPackageInput)
    .output(PackageResponseDto.MutationImportPackageResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  validatePackage: publicProcedure
    .input(MutationValidatePackageInput)
    .output(PackageResponseDto.MutationValidatePackageResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
