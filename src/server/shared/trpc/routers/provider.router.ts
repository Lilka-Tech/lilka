import { t, publicProcedure } from "../trpc-instance";
import { ProviderResponseDto } from "@/server/lilka/providers/inbound/response-dtos/provider.response-dto";
import { QueryProviderByIdInput, MutationCreateProviderInput, MutationUpdateProviderInput, MutationDeleteProviderInput } from "@/server/lilka/providers/domain/dtos/provider.dto";

export const providerRouter = t.router({
  queryProviders: publicProcedure
    .output(ProviderResponseDto.QueryProvidersResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  queryProviderById: publicProcedure
    .input(QueryProviderByIdInput)
    .output(ProviderResponseDto.QueryProviderByIdResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  createProvider: publicProcedure
    .input(MutationCreateProviderInput)
    .output(ProviderResponseDto.MutationCreateProviderResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  updateProvider: publicProcedure
    .input(MutationUpdateProviderInput)
    .output(ProviderResponseDto.MutationUpdateProviderResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  deleteProvider: publicProcedure
    .input(MutationDeleteProviderInput)
    .output(ProviderResponseDto.MutationDeleteProviderResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  syncAllModels: publicProcedure
    .output(ProviderResponseDto.MutationSyncAllModelsResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
