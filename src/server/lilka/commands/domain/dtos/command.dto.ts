import { z } from 'zod';
import { CommandResponseDto } from '../../inbound/response-dtos/command.response-dto';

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

// tRPC re-exports: expose namespace members as top-level consts
export const CreateCommandSchema = CommandDto.CreateInput;
export const UpdateCommandSchema = CommandDto.UpdateInput;
export const MutationCreateCommandInput = CommandDto.MutationCreateCommandInput;
export const MutationUpdateCommandInput = CommandDto.MutationUpdateCommandInput;
export const MutationDeleteCommandInput = CommandDto.MutationDeleteCommandInput;
export const QueryCommandByIdInput = CommandDto.QueryCommandByIdInput;
export const QueryCommandsByAgentInput = CommandDto.QueryCommandsByAgentInput;

// Backward-compat output re-exports for generated tRPC clients.
export const MutationCreateCommandOutput = CommandResponseDto.MutationCreateCommandOutput;
export const MutationUpdateCommandOutput = CommandResponseDto.MutationUpdateCommandOutput;
export const MutationDeleteCommandOutput = CommandResponseDto.MutationDeleteCommandOutput;
export const QueryCommandsOutput = CommandResponseDto.QueryCommandsOutput;
export const QueryCommandByIdOutput = CommandResponseDto.QueryCommandByIdOutput;
export const QueryCommandsByAgentOutput = CommandResponseDto.QueryCommandsByAgentOutput;

// Backward-compat type re-exports for client consumers.
export type { CommandResponse as CommandDto } from '../../inbound/response-dtos/command.response-dto';
