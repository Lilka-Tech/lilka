import { t, publicProcedure } from "../trpc-instance";
import { AgentResponseDto } from "@/server/lilka/agents/inbound/response-dtos/agent.response-dto";
import { QueryAgentByIdInput, MutationCreateAgentInput, MutationUpdateAgentInput } from "@/server/lilka/agents/domain/dtos/agent.dto";
import { z } from "zod";

export const agentRouter = t.router({
  queryAgents: publicProcedure
    .output(AgentResponseDto.QueryAgentsOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  queryAgentById: publicProcedure
    .input(QueryAgentByIdInput)
    .output(AgentResponseDto.QueryAgentByIdOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  createAgent: publicProcedure
    .input(MutationCreateAgentInput)
    .output(AgentResponseDto.MutationCreateAgentOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  updateAgent: publicProcedure
    .input(MutationUpdateAgentInput)
    .output(AgentResponseDto.MutationUpdateAgentOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  deleteAgent: publicProcedure
    .input(z.object({ id: z.string() }))
    .output(z.object({ success: z.boolean() }))
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
