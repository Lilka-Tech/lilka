import { z } from 'zod';

export const CreateCommandSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  agentId: z.uuid(),
  inputTemplate: z.string().optional(),
});

export const UpdateCommandSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  inputTemplate: z.string().optional(),
});

export type CreateCommandInput = z.infer<typeof CreateCommandSchema>;
export type UpdateCommandInput = z.infer<typeof UpdateCommandSchema>;

export const CommandSchema = CreateCommandSchema.extend({
  id: z.uuid(),
}).loose();

export type CommandDto = z.infer<typeof CommandSchema>;

export const MutationCreateCommand = {
  input: CreateCommandSchema,
  output: CommandSchema,
};

export const MutationUpdateCommand = {
  input: UpdateCommandSchema,
  output: CommandSchema,
};

export const MutationDeleteCommand = {
  input: z.string(),
  output: CommandSchema,
};

export const QueryCommands = {
  output: z.array(CommandSchema),
};

export const QueryCommandById = {
  input: z.string(),
  output: CommandSchema,
};

export const QueryCommandsByAgent = {
  input: z.string(),
  output: z.array(CommandSchema),
};

export const ExecuteCommandSchema = z.object({
  commandId: z.uuid(),
  input: z.string(),
});

export type ExecuteCommandInput = z.infer<typeof ExecuteCommandSchema>;

export const MutationExecuteCommand = {
  input: ExecuteCommandSchema,
  output: z.string(),
};
