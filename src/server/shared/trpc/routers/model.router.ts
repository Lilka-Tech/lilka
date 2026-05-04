import { t, publicProcedure } from "../trpc-instance";
import { ModelResponseDto } from "@/server/lilka/models/inbound/response-dtos/model.response-dto";
import { QueryModelByIdInput, QueryModelsByProviderInput, MutationCreateModelInput, MutationUpdateModelInput } from "@/server/lilka/models/domain/dtos/model.dto";
import { z } from "zod";

export const modelRouter = t.router({
  queryModels: publicProcedure
    .output(ModelResponseDto.QueryModelsResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  queryModelById: publicProcedure
    .input(QueryModelByIdInput)
    .output(ModelResponseDto.QueryModelByIdResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  queryModelsByProvider: publicProcedure
    .input(QueryModelsByProviderInput)
    .output(ModelResponseDto.QueryModelsByProviderResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  createModel: publicProcedure
    .input(MutationCreateModelInput)
    .output(ModelResponseDto.MutationCreateModelResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  updateModel: publicProcedure
    .input(MutationUpdateModelInput)
    .output(ModelResponseDto.MutationUpdateModelResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  deleteModel: publicProcedure
    .input(z.object({ id: z.string() }))
    .output(z.object({ success: z.boolean() }))
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
