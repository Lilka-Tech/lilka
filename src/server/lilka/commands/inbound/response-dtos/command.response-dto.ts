import { z } from 'zod';

export namespace CommandResponseDto {
  export const CommandResponse = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
    inputTemplate: z.string().nullable().optional(),
    agentId: z.string().nullable().optional(),
  });

  export const CommandListResponse = z.array(CommandResponse);

  export const MutationCreateCommandOutput = CommandResponse;
  export const MutationUpdateCommandOutput = CommandResponse.nullable();
  export const MutationDeleteCommandOutput = z.void();
  export const QueryCommandsOutput = CommandListResponse;
  export const QueryCommandByIdOutput = CommandResponse.nullable();
  export const QueryCommandsByAgentOutput = CommandListResponse;
}

export type CommandResponse = z.infer<typeof CommandResponseDto.CommandResponse>;
