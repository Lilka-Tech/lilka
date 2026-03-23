import { z } from 'zod';

export const CreateAgentSchema = z.object({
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

export const UpdateAgentSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  systemPrompt: z.string().min(1).optional(),
  toolPermissions: z
    .array(
      z.object({
        toolId: z.uuid(),
        needsApproval: z.boolean(),
      }),
    )
    .optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().positive().optional(),
  topP: z.number().min(0).max(1).optional(),
  presencePenalty: z.number().min(-2).max(2).optional(),
  frequencyPenalty: z.number().min(-2).max(2).optional(),
});

export type CreateAgentInput = z.infer<typeof CreateAgentSchema>;
export type UpdateAgentInput = z.infer<typeof UpdateAgentSchema>;

export const AgentSchema = CreateAgentSchema.extend({
  id: z.uuid(),
}).loose();

export type AgentDto = z.infer<typeof AgentSchema>;

export const MutationCreateAgentInput = CreateAgentSchema;
export const MutationCreateAgentOutput = AgentSchema;

export const MutationUpdateAgentInput = UpdateAgentSchema;
export const MutationUpdateAgentOutput = AgentSchema;

export const MutationDeleteAgentInput = z.string();
export const MutationDeleteAgentOutput = AgentSchema;

export const QueryAgentsOutput = z.array(AgentSchema);

export const QueryAgentByIdInput = z.string();
export const QueryAgentByIdOutput = AgentSchema;

export const ExecuteAgentSchema = z.object({
  agentId: z.uuid(),
  userPrompt: z.string(),
  conversationId: z.uuid(),
  agencyId: z.uuid().optional(),
  stepId: z.uuid().optional(),
  commandId: z.uuid().optional(),
});

export type ExecuteAgentInput = z.infer<typeof ExecuteAgentSchema>;

export const SubscriptionOnAgentExecuteInput = ExecuteAgentSchema;
