import { z } from 'zod';
import { ToolResponseDto } from './tool.response-dto';

export class ToolGroupResponseDto {
  static ToolGroupResponse = z.object({
    id: z.uuid(),
    name: z.string().min(1),
    slug: z.string().min(1),
    description: z.string().min(1),
    icon: z.string().nullable(),
    tools: z.array(ToolResponseDto.ToolResponse),
  });

  static ToolGroupListResponse = z.array(ToolGroupResponseDto.ToolGroupResponse);

  static QueryToolGroupsResponse = ToolGroupResponseDto.ToolGroupListResponse;
  static QueryToolGroupBySlugResponse = ToolGroupResponseDto.ToolGroupResponse.nullable();
}
