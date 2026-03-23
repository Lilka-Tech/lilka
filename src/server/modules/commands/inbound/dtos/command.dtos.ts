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

export const MutationCreateCommandInput = CreateCommandSchema;
export const MutationCreateCommandOutput = CommandSchema;

export const MutationUpdateCommandInput = UpdateCommandSchema;
export const MutationUpdateCommandOutput = CommandSchema;

export const MutationDeleteCommandInput = z.string();
export const MutationDeleteCommandOutput = CommandSchema;

export const QueryCommandsOutput = z.array(CommandSchema);

export const QueryCommandByIdInput = z.string();
export const QueryCommandByIdOutput = CommandSchema;

export const QueryCommandsByAgentInput = z.string();
export const QueryCommandsByAgentOutput = z.array(CommandSchema);

export const ExecuteCommandSchema = z.object({
  commandId: z.uuid(),
  input: z.string(),
});

export type ExecuteCommandInput = z.infer<typeof ExecuteCommandSchema>;

export const MutationExecuteCommandInput = ExecuteCommandSchema;
export const MutationExecuteCommandOutput = z.string();
