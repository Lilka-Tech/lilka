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
  createdAt: z.date(),
  updatedAt: z.date(),
});

export type CreateMcpInput = z.infer<typeof CreateMcpSchema>;
export type UpdateMcpInput = z.infer<typeof UpdateMcpSchema>;

export const QueryMcps = {
  output: z.array(McpSchema),
};

export const QueryMcpById = {
  input: z.uuid(),
  output: McpSchema,
};

export const MutationCreateMcp = {
  input: CreateMcpSchema,
  output: McpSchema,
};

export const MutationUpdateMcp = {
  input: UpdateMcpSchema,
  output: McpSchema,
};

export const MutationDeleteMcp = {
  input: z.object({ id: z.uuid() }),
  output: z.any(),
};
