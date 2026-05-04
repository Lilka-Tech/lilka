import { t, publicProcedure } from "../trpc-instance";
import { ToolGroupResponseDto } from "@/server/lilka/tools/inbound/response-dtos/tool-group.response-dto";
import { QueryToolGroupBySlugInput } from "@/server/lilka/tools/domain/dtos/tool-group.dto";

export const toolGroupRouter = t.router({
  queryToolGroups: publicProcedure
    .output(ToolGroupResponseDto.QueryToolGroupsResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  queryToolGroupBySlug: publicProcedure
    .input(QueryToolGroupBySlugInput)
    .output(ToolGroupResponseDto.QueryToolGroupBySlugResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
