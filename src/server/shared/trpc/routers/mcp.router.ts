import { t, publicProcedure } from "../trpc-instance";
import { McpResponseDto } from "@/server/lilka/mcp/inbound/response-dtos/mcp.response-dto";
import { QueryMcpByIdInput, MutationCreateMcpInput, MutationUpdateMcpInput, MutationDeleteMcpInput } from "@/server/lilka/mcp/domain/dtos/mcp.dto";

export const mcpRouter = t.router({
  queryMcps: publicProcedure
    .output(McpResponseDto.QueryMcpsOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  queryMcpById: publicProcedure
    .input(QueryMcpByIdInput)
    .output(McpResponseDto.QueryMcpByIdOutput)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  createMcp: publicProcedure
    .input(MutationCreateMcpInput)
    .output(McpResponseDto.MutationCreateMcpOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  updateMcp: publicProcedure
    .input(MutationUpdateMcpInput)
    .output(McpResponseDto.MutationUpdateMcpOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  deleteMcp: publicProcedure
    .input(MutationDeleteMcpInput)
    .output(McpResponseDto.MutationDeleteMcpOutput)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
