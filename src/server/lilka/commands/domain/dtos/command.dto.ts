import { z } from 'zod';

export namespace CommandDto {
  export const CreateInput = z.object({
    name: z.string().min(1),
    description: z.string().min(1),
    agentId: z.uuid(),
    inputTemplate: z.string().optional(),
  });

  export const UpdateInput = z.object({
    id: z.uuid(),
    name: z.string().min(1).optional(),
    description: z.string().min(1).optional(),
    agentId: z.uuid().optional(),
    inputTemplate: z.string().optional(),
  });

  export const MutationCreateCommandInput = CreateInput;
  export const MutationUpdateCommandInput = UpdateInput;
  export const MutationDeleteCommandInput = z.string();
  export const QueryCommandByIdInput = z.string();
  export const QueryCommandsByAgentInput = z.string();
}

export type CreateCommandInput = z.infer<typeof CommandDto.CreateInput>;
export type UpdateCommandInput = z.infer<typeof CommandDto.UpdateInput>;

export const CreateCommandSchema = CommandDto.CreateInput;
export const UpdateCommandSchema = CommandDto.UpdateInput;
export const MutationCreateCommandInput = CommandDto.MutationCreateCommandInput;
export const MutationUpdateCommandInput = CommandDto.MutationUpdateCommandInput;
export const MutationDeleteCommandInput = CommandDto.MutationDeleteCommandInput;
export const QueryCommandByIdInput = CommandDto.QueryCommandByIdInput;
export const QueryCommandsByAgentInput = CommandDto.QueryCommandsByAgentInput;
export type CommandCreateData = z.infer<typeof CommandDto.CreateInput>;
export type CommandUpdateData = z.infer<typeof CommandDto.UpdateInput>;
