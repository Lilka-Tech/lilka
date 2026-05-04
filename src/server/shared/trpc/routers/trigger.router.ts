import { t, publicProcedure } from "../trpc-instance";
import { TriggerResponseDto } from "@/server/lilka/triggers/inbound/response-dtos/trigger.response-dto";
import { QueryTriggerByIdInput, QueryValidateCronInput, MutationCreateTriggerInput, MutationUpdateTriggerInput } from "@/server/lilka/triggers/domain/dtos/trigger.dto";
import { z } from "zod";

export const triggerRouter = t.router({
  queryTriggers: publicProcedure
    .output(TriggerResponseDto.QueryTriggersResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  queryTriggerById: publicProcedure
    .input(QueryTriggerByIdInput)
    .output(TriggerResponseDto.QueryTriggerByIdResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  validateCronExpression: publicProcedure
    .input(QueryValidateCronInput)
    .output(TriggerResponseDto.QueryValidateCronResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  createTrigger: publicProcedure
    .input(MutationCreateTriggerInput)
    .output(TriggerResponseDto.MutationCreateTriggerResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  updateTrigger: publicProcedure
    .input(MutationUpdateTriggerInput)
    .output(TriggerResponseDto.MutationUpdateTriggerResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  deleteTrigger: publicProcedure
    .input(z.object({ id: z.string() }))
    .output(z.object({ success: z.boolean() }))
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
