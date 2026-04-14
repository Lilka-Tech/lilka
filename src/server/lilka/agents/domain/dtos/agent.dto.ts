import { z } from 'zod';
import { ModelSchema } from '@/server/lilka/models/domain/dtos/model.dto';

export class AgentDtoHelper {
  static CreateAgentSchema = z.object({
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

  static UpdateAgentSchema = z.object({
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

  // Output schema matches the entity shape with loaded relations
  static ToolPermissionOutputSchema = z.object({
    agentId: z.string(),
    toolId: z.string(),
    needsApproval: z.boolean(),
  });

  static SkillRefSchema = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
  });

  static AgentOutputSchema = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
    systemPrompt: z.string(),
    temperature: z.number().nullable().optional(),
    maxTokens: z.number().nullable().optional(),
    topP: z.number().nullable().optional(),
    presencePenalty: z.number().nullable().optional(),
    frequencyPenalty: z.number().nullable().optional(),
    model: ModelSchema.nullable().optional(),
    skills: z.array(AgentDtoHelper.SkillRefSchema).optional(),
    toolPermissions: z.array(AgentDtoHelper.ToolPermissionOutputSchema).optional(),
    inputModalities: z.array(z.string()).nullable().optional(),
    outputModalities: z.array(z.string()).nullable().optional(),
  });

  static MutationCreateAgentInput = AgentDtoHelper.CreateAgentSchema;
  static MutationCreateAgentOutput = AgentDtoHelper.AgentOutputSchema;

  static MutationUpdateAgentInput = AgentDtoHelper.UpdateAgentSchema;
  static MutationUpdateAgentOutput = AgentDtoHelper.AgentOutputSchema.nullable();

  static MutationDeleteAgentInput = z.string();
  static MutationDeleteAgentOutput = z.void();

  static QueryAgentsOutput = z.array(AgentDtoHelper.AgentOutputSchema);

  static QueryAgentByIdInput = z.string();
  static QueryAgentByIdOutput = AgentDtoHelper.AgentOutputSchema.nullable();

  static ExecuteAgentSchema = z.object({
    agentId: z.uuid(),
    userPrompt: z.string(),
    conversationId: z.uuid(),
    agencyId: z.uuid().optional(),
    stepId: z.uuid().optional(),
    commandId: z.uuid().optional(),
  });

  static MutationExecuteAgentInput = AgentDtoHelper.ExecuteAgentSchema;
  static MutationExecuteAgentOutput = z.string();

  static SubscriptionOnAgentExecuteInput = AgentDtoHelper.ExecuteAgentSchema;
}

export type CreateAgentInput = z.infer<typeof AgentDtoHelper.CreateAgentSchema>;
export type UpdateAgentInput = z.infer<typeof AgentDtoHelper.UpdateAgentSchema>;
export type AgentDto = z.infer<typeof AgentDtoHelper.AgentOutputSchema>;
export type ExecuteAgentInput = z.infer<typeof AgentDtoHelper.ExecuteAgentSchema>;
export type SubscriptionOnAgentExecuteInput = z.infer<typeof AgentDtoHelper.ExecuteAgentSchema>;


// tRPC re-exports: expose Helper members as top-level consts
export const AgentOutputSchema = AgentDtoHelper.AgentOutputSchema;
export const CreateAgentSchema = AgentDtoHelper.CreateAgentSchema;
export const ExecuteAgentSchema = AgentDtoHelper.ExecuteAgentSchema;
export const MutationCreateAgentInput = AgentDtoHelper.MutationCreateAgentInput;
export const MutationCreateAgentOutput = AgentDtoHelper.MutationCreateAgentOutput;
export const MutationDeleteAgentInput = AgentDtoHelper.MutationDeleteAgentInput;
export const MutationDeleteAgentOutput = AgentDtoHelper.MutationDeleteAgentOutput;
export const MutationExecuteAgentInput = AgentDtoHelper.MutationExecuteAgentInput;
export const MutationExecuteAgentOutput = AgentDtoHelper.MutationExecuteAgentOutput;
export const MutationUpdateAgentInput = AgentDtoHelper.MutationUpdateAgentInput;
export const MutationUpdateAgentOutput = AgentDtoHelper.MutationUpdateAgentOutput;
export const QueryAgentByIdInput = AgentDtoHelper.QueryAgentByIdInput;
export const QueryAgentByIdOutput = AgentDtoHelper.QueryAgentByIdOutput;
export const QueryAgentsOutput = AgentDtoHelper.QueryAgentsOutput;
export const SkillRefSchema = AgentDtoHelper.SkillRefSchema;
export const SubscriptionOnAgentExecuteInput = AgentDtoHelper.SubscriptionOnAgentExecuteInput;
export const ToolPermissionOutputSchema = AgentDtoHelper.ToolPermissionOutputSchema;
export const UpdateAgentSchema = AgentDtoHelper.UpdateAgentSchema;
