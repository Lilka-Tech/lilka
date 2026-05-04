import { t, publicProcedure } from "../trpc-instance";
import { CommandResponseDto } from "@/server/lilka/commands/inbound/response-dtos/command.response-dto";
import { QueryCommandByIdInput, QueryCommandsByAgentInput, MutationCreateCommandInput, MutationUpdateCommandInput, MutationDeleteCommandInput } from "@/server/lilka/commands/domain/dtos/command.dto";

export const commandRouter = t.router({
  queryCommands: publicProcedure
    .output(CommandResponseDto.QueryCommandsOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  queryCommandById: publicProcedure
    .input(QueryCommandByIdInput)
    .output(CommandResponseDto.QueryCommandByIdOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  queryCommandsByAgent: publicProcedure
    .input(QueryCommandsByAgentInput)
    .output(CommandResponseDto.QueryCommandsByAgentOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  createCommand: publicProcedure
    .input(MutationCreateCommandInput)
    .output(CommandResponseDto.MutationCreateCommandOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  updateCommand: publicProcedure
    .input(MutationUpdateCommandInput)
    .output(CommandResponseDto.MutationUpdateCommandOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  deleteCommand: publicProcedure
    .input(MutationDeleteCommandInput)
    .output(CommandResponseDto.MutationDeleteCommandOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
