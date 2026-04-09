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

export type CreateAgentInput = z.infer<typeof CreateAgentSchema>;
export type UpdateAgentInput = z.infer<typeof UpdateAgentSchema>;

// Output schema matches the entity shape with loaded relations
const ToolPermissionOutputSchema = z
  .object({
    agentId: z.string(),
    toolId: z.string(),
    needsApproval: z.boolean(),
  })
  ;

const SkillRefSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
  })
  ;

const AgentOutputSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
    systemPrompt: z.string(),
    temperature: z.number().nullable().optional(),
    maxTokens: z.number().nullable().optional(),
    topP: z.number().nullable().optional(),
    presencePenalty: z.number().nullable().optional(),
    frequencyPenalty: z.number().nullable().optional(),
    model: z.looseObject({}).nullable().optional(),
    skills: z.array(SkillRefSchema).optional(),
    toolPermissions: z.array(ToolPermissionOutputSchema).optional(),
    inputModalities: z.array(z.string()).nullable().optional(),
    outputModalities: z.array(z.string()).nullable().optional(),
  })
  ;

export type AgentDto = z.infer<typeof AgentOutputSchema>;

export const MutationCreateAgentInput = CreateAgentSchema;
export const MutationCreateAgentOutput = AgentOutputSchema;

export const MutationUpdateAgentInput = UpdateAgentSchema;
export const MutationUpdateAgentOutput = AgentOutputSchema.nullable();

export const MutationDeleteAgentInput = z.string();
export const MutationDeleteAgentOutput = z.void();

export const QueryAgentsOutput = z.array(AgentOutputSchema);

export const QueryAgentByIdInput = z.string();
export const QueryAgentByIdOutput = AgentOutputSchema.nullable();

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
