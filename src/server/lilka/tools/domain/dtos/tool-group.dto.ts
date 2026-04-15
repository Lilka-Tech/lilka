import { z } from 'zod';

export class ToolGroupDtoHelper {
  static QueryToolGroupBySlugInput = z.string();
}

export type QueryToolGroupBySlugInput = z.infer<
  typeof ToolGroupDtoHelper.QueryToolGroupBySlugInput
>;

// tRPC re-exports
export const QueryToolGroupBySlugInput = ToolGroupDtoHelper.QueryToolGroupBySlugInput;

// Backward-compat re-exports — canonical definitions now in inbound/response-dtos/
import { ToolGroupResponseDto } from '../../inbound/response-dtos/tool-group.response-dto';
export const ToolGroupSchema = ToolGroupResponseDto.ToolGroupResponse;
export const QueryToolGroupsOutput = ToolGroupResponseDto.QueryToolGroupsResponse;
export const QueryToolGroupBySlugOutput = ToolGroupResponseDto.QueryToolGroupBySlugResponse;
export type ToolGroupDto = z.infer<typeof ToolGroupResponseDto.ToolGroupResponse>;
export type QueryToolGroupsOutput = z.infer<typeof ToolGroupResponseDto.QueryToolGroupsResponse>;
export type QueryToolGroupBySlugOutput = z.infer<
  typeof ToolGroupResponseDto.QueryToolGroupBySlugResponse
>;
