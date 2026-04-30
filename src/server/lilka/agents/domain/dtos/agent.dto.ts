import { z } from 'zod';

export namespace AgentDto {
  export const CreateInput = z.object({
    name: z.string().min(1),
    description: z.string().min(1),
    emoji: z.string().trim().min(1).max(16).optional(),
    systemPrompt: z.string().min(1),
    modelId: z.uuid().optional(),
    toolPermissions: z
      .array(
        z.object({
          toolId: z.uuid(),
        }),
      )
      .optional(),
    mcpPermissions: z
      .array(
        z.object({
          mcpId: z.uuid(),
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
    emoji: z.string().trim().min(1).max(16).nullable().optional(),
    systemPrompt: z.string().min(1).optional(),
    modelId: z.uuid().optional(),
    toolPermissions: z
      .array(
        z.object({
          toolId: z.uuid(),
        }),
      )
      .optional(),
    mcpPermissions: z
      .array(
        z.object({
          mcpId: z.uuid(),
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
  export const MutationDeleteAgentInput = z.object({ id: z.uuid() });
  export const MutationExecuteAgentInput = ExecuteInput;
  export const QueryAgentByIdInput = z.object({ id: z.uuid() });
  export const SubscriptionOnAgentExecuteInput = ExecuteInput;
}

export type CreateAgentInput = z.infer<typeof AgentDto.CreateInput>;
export type UpdateAgentInput = z.infer<typeof AgentDto.UpdateInput>;
export type ExecuteAgentInput = z.infer<typeof AgentDto.ExecuteInput>;
export type SubscriptionOnAgentExecuteInput = z.infer<typeof AgentDto.ExecuteInput>;

export const CreateAgentSchema = AgentDto.CreateInput;
export const UpdateAgentSchema = AgentDto.UpdateInput;
export const ExecuteAgentSchema = AgentDto.ExecuteInput;
export const MutationCreateAgentInput = AgentDto.MutationCreateAgentInput;
export const MutationUpdateAgentInput = AgentDto.MutationUpdateAgentInput;
export const MutationDeleteAgentInput = AgentDto.MutationDeleteAgentInput;
export const MutationExecuteAgentInput = AgentDto.MutationExecuteAgentInput;
export const QueryAgentByIdInput = AgentDto.QueryAgentByIdInput;
export const SubscriptionOnAgentExecuteInput = AgentDto.SubscriptionOnAgentExecuteInput;

export const AgentToolPermissionInputSchema = z.object({
  toolId: z.string(),
});
export type AgentToolPermissionInput = z.infer<typeof AgentToolPermissionInputSchema>;

export const AgentToolPermissionDataSchema = z.object({
  agentId: z.string(),
  toolId: z.string(),
});
export type AgentToolPermissionData = z.infer<typeof AgentToolPermissionDataSchema>;

export const AgentMcpPermissionInputSchema = z.object({
  mcpId: z.string(),
});
export type AgentMcpPermissionInput = z.infer<typeof AgentMcpPermissionInputSchema>;

export const AgentMcpPermissionDataSchema = z.object({
  agentId: z.string(),
  mcpId: z.string(),
});
export type AgentMcpPermissionData = z.infer<typeof AgentMcpPermissionDataSchema>;

export const AgentCreateDataSchema = z.object({
  name: z.string(),
  description: z.string(),
  systemPrompt: z.string(),
  emoji: z.string().nullable().optional(),
  modelId: z.string().optional(),
  toolPermissions: z.array(AgentToolPermissionInputSchema).optional(),
  mcpPermissions: z.array(AgentMcpPermissionInputSchema).optional(),
  skillIds: z.array(z.string()).optional(),
  temperature: z.number().optional(),
  maxTokens: z.number().optional(),
  topP: z.number().optional(),
  presencePenalty: z.number().optional(),
  frequencyPenalty: z.number().optional(),
});
export type AgentCreateData = z.infer<typeof AgentCreateDataSchema>;

export const AgentUpdateDataSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  description: z.string().optional(),
  systemPrompt: z.string().optional(),
  emoji: z.string().nullable().optional(),
  modelId: z.string().nullable().optional(),
  toolPermissions: z.array(AgentToolPermissionInputSchema).optional(),
  mcpPermissions: z.array(AgentMcpPermissionInputSchema).optional(),
  skillIds: z.array(z.string()).optional(),
  temperature: z.number().optional(),
  maxTokens: z.number().optional(),
  topP: z.number().optional(),
  presencePenalty: z.number().optional(),
  frequencyPenalty: z.number().optional(),
});
export type AgentUpdateData = z.infer<typeof AgentUpdateDataSchema>;
