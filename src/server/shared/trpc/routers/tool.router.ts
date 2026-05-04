import { t, publicProcedure } from "../trpc-instance";
import { ToolResponseDto } from "@/server/lilka/tools/inbound/response-dtos/tool.response-dto";
import { QueryToolByIdInput } from "@/server/lilka/tools/domain/dtos/tool.dto";

export const toolRouter = t.router({
  queryTools: publicProcedure
    .output(ToolResponseDto.QueryToolsResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  queryToolById: publicProcedure
    .input(QueryToolByIdInput)
    .output(ToolResponseDto.QueryToolByIdResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
