import { z } from 'zod';

export namespace McpResponseDto {
  export const McpResponse = z.object({
    id: z.uuid(),
    name: z.string(),
    transport: z.enum(['sse', 'stdio']),
    command: z.string().nullable().optional(),
    args: z.array(z.string()).nullable().optional(),
    url: z.url().nullable().optional(),
    envData: z.record(z.string(), z.string()).nullable().optional(),
    createdAt: z.coerce.date(),
    updatedAt: z.coerce.date(),
  });

  export const McpConnectResultResponse = z.object({
    success: z.boolean(),
    error: z.string().optional(),
  });

  export const McpListResponse = z.array(McpResponse);

  export const McpCreateConnectResponse = z.object({
    mcp: McpResponse,
    connect: McpConnectResultResponse,
  });

  export const McpUpdateConnectResponse = z.object({
    mcp: McpResponse.nullable(),
    connect: McpConnectResultResponse,
  });

  export const MutationCreateMcpOutput = McpCreateConnectResponse;
  export const MutationUpdateMcpOutput = McpUpdateConnectResponse;
  export const MutationDeleteMcpOutput = z.void();
  export const QueryMcpsOutput = McpListResponse;
  export const QueryMcpByIdOutput = McpResponse.nullable();
}

export type McpResponse = z.infer<typeof McpResponseDto.McpResponse>;
