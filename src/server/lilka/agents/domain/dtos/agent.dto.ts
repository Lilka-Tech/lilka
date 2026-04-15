import { z } from 'zod';
import { AgentResponseDto } from '../../inbound/response-dtos/agent.response-dto';

export namespace AgentDto {
  export const CreateInput = z.object({
    name: z.string().min(1),
    description: z.string().min(1),
    systemPrompt: z.string().min(1),
    modelId: z.uuid().optional(),
    toolPermissions: z
      .array(
        z.object({
          toolId: z.uuid(),
          needsApproval: z.boolean().default(false),
        }),
      )
      .optional(),
    skillIds: z.array(z.uuid()).optional(),
    temperature: z.number().min(0).max(2).optional(),
    maxTokens: z.number().int().positive().optional(),
    topP: z.number().min(0).max(1).optional(),
    presencePenalty: z.number().min(-2).max(2).optional(),
    frequencyPenalty: z.number().min(-2).max(2).optional(),
  });

  export const UpdateInput = z.object({
    id: z.uuid(),
    name: z.string().min(1).optional(),
    description: z.string().min(1).optional(),
    systemPrompt: z.string().min(1).optional(),
    modelId: z.uuid().optional(),
    toolPermissions: z
      .array(
        z.object({
          toolId: z.uuid(),
          needsApproval: z.boolean(),
        }),
      )
      .optional(),
    skillIds: z.array(z.uuid()).optional(),
    temperature: z.number().min(0).max(2).optional(),
    maxTokens: z.number().int().positive().optional(),
    topP: z.number().min(0).max(1).optional(),
    presencePenalty: z.number().min(-2).max(2).optional(),
    frequencyPenalty: z.number().min(-2).max(2).optional(),
  });

  export const ExecuteInput = z.object({
    agentId: z.uuid(),
    userPrompt: z.string(),
    conversationId: z.uuid(),
    agencyId: z.uuid().optional(),
    stepId: z.uuid().optional(),
    commandId: z.uuid().optional(),
  });

  export const MutationCreateAgentInput = CreateInput;
  export const MutationUpdateAgentInput = UpdateInput;
  export const MutationDeleteAgentInput = z.string();
  export const MutationExecuteAgentInput = ExecuteInput;
  export const QueryAgentByIdInput = z.string();
  export const SubscriptionOnAgentExecuteInput = ExecuteInput;
}

export type CreateAgentInput = z.infer<typeof AgentDto.CreateInput>;
export type UpdateAgentInput = z.infer<typeof AgentDto.UpdateInput>;
export type ExecuteAgentInput = z.infer<typeof AgentDto.ExecuteInput>;
export type SubscriptionOnAgentExecuteInput = z.infer<typeof AgentDto.ExecuteInput>;

// tRPC re-exports: expose namespace members as top-level consts
export const CreateAgentSchema = AgentDto.CreateInput;
export const UpdateAgentSchema = AgentDto.UpdateInput;
export const ExecuteAgentSchema = AgentDto.ExecuteInput;
export const MutationCreateAgentInput = AgentDto.MutationCreateAgentInput;
export const MutationUpdateAgentInput = AgentDto.MutationUpdateAgentInput;
export const MutationDeleteAgentInput = AgentDto.MutationDeleteAgentInput;
export const MutationExecuteAgentInput = AgentDto.MutationExecuteAgentInput;
export const QueryAgentByIdInput = AgentDto.QueryAgentByIdInput;
export const SubscriptionOnAgentExecuteInput = AgentDto.SubscriptionOnAgentExecuteInput;

// Backward-compat output re-exports (response schemas) for generated tRPC clients.
export const MutationCreateAgentOutput = AgentResponseDto.MutationCreateAgentOutput;
export const MutationUpdateAgentOutput = AgentResponseDto.MutationUpdateAgentOutput;
export const MutationDeleteAgentOutput = AgentResponseDto.MutationDeleteAgentOutput;
export const MutationExecuteAgentOutput = AgentResponseDto.MutationExecuteAgentOutput;
export const QueryAgentsOutput = AgentResponseDto.QueryAgentsOutput;
export const QueryAgentByIdOutput = AgentResponseDto.QueryAgentByIdOutput;
export const AgentOutputSchema = AgentResponseDto.AgentResponse;
export const SkillRefSchema = AgentResponseDto.SkillRef;
export const ToolPermissionOutputSchema = AgentResponseDto.ToolPermissionResponse;

// Backward-compat type re-exports for client consumers.
export type { AgentResponse as AgentDto } from '../../inbound/response-dtos/agent.response-dto';
