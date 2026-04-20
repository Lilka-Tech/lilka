import { z } from 'zod';

export class ToolGroupDtoHelper {
  static QueryToolGroupBySlugInput = z.string();
}

export type QueryToolGroupBySlugInput = z.infer<typeof ToolGroupDtoHelper.QueryToolGroupBySlugInput>;

export const QueryToolGroupBySlugInput = ToolGroupDtoHelper.QueryToolGroupBySlugInput;

import { ToolGroupResponseDto } from '../../inbound/response-dtos/tool-group.response-dto';
export const QueryToolGroupsOutput = ToolGroupResponseDto.QueryToolGroupsResponse;
export const QueryToolGroupBySlugOutput = ToolGroupResponseDto.QueryToolGroupBySlugResponse;
