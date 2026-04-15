import { z } from 'zod';

export class ToolResponseDto {
  static ToolResponse = z
    .object({
      id: z.uuid(),
      name: z.string().min(1),
      description: z.string().min(1),
      source: z.string().min(1),
      parametersSchema: z.record(z.string(), z.any()).nullable().optional(),
      isActive: z.boolean().optional(),
      version: z.string().nullable().optional(),
      groupId: z.string().nullable().optional(),
      group: z
        .object({
          id: z.uuid(),
          name: z.string(),
          slug: z.string(),
          icon: z.string().nullable(),
        })
        .nullable()
        .optional(),
    })
    .loose();

  static ToolListResponse = z.array(ToolResponseDto.ToolResponse);

  static QueryToolsResponse = ToolResponseDto.ToolListResponse;
  static QueryToolByIdResponse = ToolResponseDto.ToolResponse.nullable();
}
