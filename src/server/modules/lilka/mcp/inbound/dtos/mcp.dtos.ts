import { z } from 'zod';

export const CreateMcpSchema = z.object({
  name: z.string().min(1),
  transport: z.enum(['sse', 'stdio']),
  command: z.string().optional(),
  args: z.array(z.string()).optional(),
  url: z.url().optional(),
  envData: z.record(z.string(), z.string()).optional(),
});

export const UpdateMcpSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).optional(),
  transport: z.enum(['sse', 'stdio']).optional(),
  command: z.string().optional(),
  args: z.array(z.string()).optional(),
  url: z.url().optional(),
  envData: z.record(z.string(), z.string()).optional(),
});

export const McpSchema = z.object({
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

export type CreateMcpInput = z.infer<typeof CreateMcpSchema>;
export type UpdateMcpInput = z.infer<typeof UpdateMcpSchema>;

export const QueryMcpsOutput = z.array(McpSchema);

export const QueryMcpByIdInput = z.uuid();
export const QueryMcpByIdOutput = McpSchema;

export const MutationCreateMcpInput = CreateMcpSchema;
export const MutationCreateMcpOutput = McpSchema;

export const MutationUpdateMcpInput = UpdateMcpSchema;
export const MutationUpdateMcpOutput = McpSchema;

export const MutationDeleteMcpInput = z.object({ id: z.uuid() });
export const MutationDeleteMcpOutput = McpSchema;
