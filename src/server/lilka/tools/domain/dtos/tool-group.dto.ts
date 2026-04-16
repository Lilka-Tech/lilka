import { z } from 'zod';

export class ToolGroupDtoHelper {
  static QueryToolGroupBySlugInput = z.string();
}

export type QueryToolGroupBySlugInput = z.infer<typeof ToolGroupDtoHelper.QueryToolGroupBySlugInput>;

// tRPC re-exports
export const QueryToolGroupBySlugInput = ToolGroupDtoHelper.QueryToolGroupBySlugInput;

// Backward-compat re-exports from response DTOs
import { ToolGroupResponseDto } from '../../inbound/response-dtos/tool-group.response-dto';
export const QueryToolGroupsOutput = ToolGroupResponseDto.QueryToolGroupsResponse;
export const QueryToolGroupBySlugOutput = ToolGroupResponseDto.QueryToolGroupBySlugResponse;

