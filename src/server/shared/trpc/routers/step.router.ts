import { t, publicProcedure } from "../trpc-instance";
import { StepResponseDto } from "@/server/lilka/steps/inbound/response-dtos/step.response-dto";
import { QueryStepByIdInput, QueryStepsByAgencyInput, MutationCreateStepInput, MutationUpdateStepInput, MutationDeleteStepInput } from "@/server/lilka/steps/domain/dtos/step.dto";

export const stepRouter = t.router({
  querySteps: publicProcedure
    .output(StepResponseDto.QueryStepsOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  queryStepById: publicProcedure
    .input(QueryStepByIdInput)
    .output(StepResponseDto.QueryStepByIdOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  queryStepsByAgency: publicProcedure
    .input(QueryStepsByAgencyInput)
    .output(StepResponseDto.QueryStepsByAgencyOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  createStep: publicProcedure
    .input(MutationCreateStepInput)
    .output(StepResponseDto.MutationCreateStepOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  updateStep: publicProcedure
    .input(MutationUpdateStepInput)
    .output(StepResponseDto.MutationUpdateStepOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  deleteStep: publicProcedure
    .input(MutationDeleteStepInput)
    .output(StepResponseDto.MutationDeleteStepOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
