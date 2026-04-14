import { z } from 'zod';

export class McpDtoHelper {
  static CreateMcpSchema = z.object({
    name: z.string().min(1),
    transport: z.enum(['sse', 'stdio']),
    command: z.string().optional(),
    args: z.array(z.string()).optional(),
    url: z.url().optional(),
    envData: z.record(z.string(), z.string()).optional(),
  });

  static UpdateMcpSchema = z.object({
    id: z.uuid(),
    name: z.string().min(1).optional(),
    transport: z.enum(['sse', 'stdio']).optional(),
    command: z.string().optional(),
    args: z.array(z.string()).optional(),
    url: z.url().optional(),
    envData: z.record(z.string(), z.string()).optional(),
  });

  static McpSchema = z.object({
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

  static QueryMcpsOutput = z.array(McpDtoHelper.McpSchema);

  static QueryMcpByIdInput = z.uuid();
  static QueryMcpByIdOutput = McpDtoHelper.McpSchema;

  static McpConnectResultSchema = z.object({
    success: z.boolean(),
    error: z.string().optional(),
  });

  static MutationCreateMcpInput = McpDtoHelper.CreateMcpSchema;
  static MutationCreateMcpOutput = z.object({
    mcp: McpDtoHelper.McpSchema,
    connect: McpDtoHelper.McpConnectResultSchema,
  });

  static MutationUpdateMcpInput = McpDtoHelper.UpdateMcpSchema;
  static MutationUpdateMcpOutput = z.object({
    mcp: McpDtoHelper.McpSchema.nullable(),
    connect: McpDtoHelper.McpConnectResultSchema,
  });

  static MutationDeleteMcpInput = z.object({ id: z.uuid() });
  static MutationDeleteMcpOutput = McpDtoHelper.McpSchema;
}


// tRPC re-exports: expose Helper members as top-level consts
export const CreateMcpSchema = McpDtoHelper.CreateMcpSchema;
export const McpConnectResultSchema = McpDtoHelper.McpConnectResultSchema;
export const McpSchema = McpDtoHelper.McpSchema;
export const MutationCreateMcpInput = McpDtoHelper.MutationCreateMcpInput;
export const MutationCreateMcpOutput = McpDtoHelper.MutationCreateMcpOutput;
export const MutationDeleteMcpInput = McpDtoHelper.MutationDeleteMcpInput;
export const MutationDeleteMcpOutput = McpDtoHelper.MutationDeleteMcpOutput;
export const MutationUpdateMcpInput = McpDtoHelper.MutationUpdateMcpInput;
export const MutationUpdateMcpOutput = McpDtoHelper.MutationUpdateMcpOutput;
export const QueryMcpByIdInput = McpDtoHelper.QueryMcpByIdInput;
export const QueryMcpByIdOutput = McpDtoHelper.QueryMcpByIdOutput;
export const QueryMcpsOutput = McpDtoHelper.QueryMcpsOutput;
export const UpdateMcpSchema = McpDtoHelper.UpdateMcpSchema;

export type CreateMcpInput = z.infer<typeof McpDtoHelper.CreateMcpSchema>;
export type UpdateMcpInput = z.infer<typeof McpDtoHelper.UpdateMcpSchema>;
