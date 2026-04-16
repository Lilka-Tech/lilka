import { z } from 'zod';

export class ToolDtoHelper {
  static QueryToolByIdInput = z.string();
}

export type QueryToolByIdInput = z.infer<typeof ToolDtoHelper.QueryToolByIdInput>;

// tRPC re-exports
export const QueryToolByIdInput = ToolDtoHelper.QueryToolByIdInput;

// Backward-compat re-exports from response DTOs
import { ToolResponseDto } from '../../inbound/response-dtos/tool.response-dto';
export const QueryToolsOutput = ToolResponseDto.QueryToolsResponse;
export const QueryToolByIdOutput = ToolResponseDto.QueryToolByIdResponse;

