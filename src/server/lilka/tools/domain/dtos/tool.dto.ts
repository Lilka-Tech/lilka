import { z } from 'zod';

export class ToolDtoHelper {
  static QueryToolByIdInput = z.string();
}

export type QueryToolByIdInput = z.infer<typeof ToolDtoHelper.QueryToolByIdInput>;

// tRPC re-exports
export const QueryToolByIdInput = ToolDtoHelper.QueryToolByIdInput;

// Backward-compat re-exports — canonical definitions now in inbound/response-dtos/
import { ToolResponseDto } from '../../inbound/response-dtos/tool.response-dto';
export const ToolSchema = ToolResponseDto.ToolResponse;
export const QueryToolsOutput = ToolResponseDto.QueryToolsResponse;
export const QueryToolByIdOutput = ToolResponseDto.QueryToolByIdResponse;
export type ToolDto = z.infer<typeof ToolResponseDto.ToolResponse>;
export type QueryToolsOutput = z.infer<typeof ToolResponseDto.QueryToolsResponse>;
export type QueryToolByIdOutput = z.infer<typeof ToolResponseDto.QueryToolByIdResponse>;
