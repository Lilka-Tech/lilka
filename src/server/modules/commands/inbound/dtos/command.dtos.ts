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
  agentId: z.uuid().optional(),
  inputTemplate: z.string().optional(),
});

export type CreateCommandInput = z.infer<typeof CreateCommandSchema>;
export type UpdateCommandInput = z.infer<typeof UpdateCommandSchema>;

// Output schema matches entity shape with loaded relations
const CommandOutputSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
    inputTemplate: z.string().nullable().optional(),
    agentId: z.string().optional(),
    agent: z.any().nullable().optional(),
  })
  .passthrough();

export type CommandDto = z.infer<typeof CommandOutputSchema>;

export const MutationCreateCommandInput = CreateCommandSchema;
export const MutationCreateCommandOutput = CommandOutputSchema;

export const MutationUpdateCommandInput = UpdateCommandSchema;
export const MutationUpdateCommandOutput = CommandOutputSchema.nullable();

export const MutationDeleteCommandInput = z.string();
export const MutationDeleteCommandOutput = z.any();

export const QueryCommandsOutput = z.array(CommandOutputSchema);

export const QueryCommandByIdInput = z.string();
export const QueryCommandByIdOutput = CommandOutputSchema.nullable();

export const QueryCommandsByAgentInput = z.string();
export const QueryCommandsByAgentOutput = z.array(CommandOutputSchema);

export const ExecuteCommandSchema = z.object({
  commandId: z.uuid(),
  input: z.string(),
});

export type ExecuteCommandInput = z.infer<typeof ExecuteCommandSchema>;

export const MutationExecuteCommandInput = ExecuteCommandSchema;
export const MutationExecuteCommandOutput = z.string();
