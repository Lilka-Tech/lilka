import { z } from 'zod';

export namespace McpDto {
  export const CreateInput = z.object({
    name: z.string().min(1),
    transport: z.enum(['sse', 'stdio']),
    command: z.string().optional(),
    args: z.array(z.string()).optional(),
    url: z.url().optional(),
    envData: z.record(z.string(), z.string()).optional(),
  });

  export const UpdateInput = z.object({
    id: z.uuid(),
    name: z.string().min(1).optional(),
    transport: z.enum(['sse', 'stdio']).optional(),
    command: z.string().optional(),
    args: z.array(z.string()).optional(),
    url: z.url().optional(),
    envData: z.record(z.string(), z.string()).optional(),
  });

  export const MutationCreateMcpInput = CreateInput;
  export const MutationUpdateMcpInput = UpdateInput;
  export const MutationDeleteMcpInput = z.object({ id: z.uuid() });
  export const QueryMcpByIdInput = z.object({ id: z.uuid() });
}

export type CreateMcpInput = z.infer<typeof McpDto.CreateInput>;
export type UpdateMcpInput = z.infer<typeof McpDto.UpdateInput>;

export const CreateMcpSchema = McpDto.CreateInput;
export const UpdateMcpSchema = McpDto.UpdateInput;
export const MutationCreateMcpInput = McpDto.MutationCreateMcpInput;
export const MutationUpdateMcpInput = McpDto.MutationUpdateMcpInput;
export const MutationDeleteMcpInput = McpDto.MutationDeleteMcpInput;
export const QueryMcpByIdInput = McpDto.QueryMcpByIdInput;

export const McpCreateDataSchema = z.object({
  name: z.string(),
  transport: z.enum(['sse', 'stdio']),
  command: z.string().optional(),
  args: z.array(z.string()).optional(),
  url: z.string().optional(),
  envData: z.record(z.string(), z.string()).optional(),
});
export type McpCreateData = z.infer<typeof McpCreateDataSchema>;

export const McpUpdateDataSchema = McpCreateDataSchema.partial().extend({ id: z.string() });
export type McpUpdateData = z.infer<typeof McpUpdateDataSchema>;

export const McpConnectResultSchema = z.object({
  success: z.boolean(),
  error: z.string().optional(),
});
export type McpConnectResult = z.infer<typeof McpConnectResultSchema>;

export const McpUpdatePayloadSchema = McpCreateDataSchema.partial();
export type McpUpdatePayload = z.infer<typeof McpUpdatePayloadSchema>;

export type ToolParametersSchema = Record<string, unknown>;

export type ToolDefinition = {
  name: string;
  description: string;
  group: string;
  parametersSchema: ToolParametersSchema;
  // biome-ignore lint/suspicious/noExplicitAny: Runtime-validated via JSONSchema
  execute?: (args: any) => Promise<unknown>;
};
