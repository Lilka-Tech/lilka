import type { UUID } from 'node:crypto';
import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

const AgentToolPermissionInputSchema = z.object({
  toolId: UuidSchema,
});

const AgentMcpPermissionInputSchema = z.object({
  mcpId: UuidSchema,
});

const AgentProviderResponseSchema = z
  .object({
    id: UuidSchema,
    name: z.string(),
  })
  .nullable()
  .optional();

const AgentModelResponseSchema = z
  .object({
    id: UuidSchema,
    name: z.string(),
    supportsTools: z.boolean(),
    supportsStreaming: z.boolean(),
    contextWindow: z.number().nullable().optional(),
    provider: AgentProviderResponseSchema,
    inputModalities: z.array(z.string()).nullable().optional(),
    outputModalities: z.array(z.string()).nullable().optional(),
    pricePerMTokensIn: z.number().nullable().optional(),
    pricePerMTokensOut: z.number().nullable().optional(),
  })
  .nullable()
  .optional();

const AgentSkillResponseSchema = z.object({
  id: UuidSchema,
  name: z.string(),
  description: z.string(),
});

const AgentToolPermissionResponseSchema = z.object({
  agentId: UuidSchema,
  toolId: UuidSchema,
});

const AgentMcpPermissionResponseSchema = z.object({
  agentId: UuidSchema,
  mcpId: UuidSchema,
});

export const CreateAgentSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  emoji: z.string().trim().min(1).max(16).optional(),
  systemPrompt: z.string().min(1),
  modelId: UuidSchema.optional(),
  toolPermissions: z.array(AgentToolPermissionInputSchema).optional(),
  mcpPermissions: z.array(AgentMcpPermissionInputSchema).optional(),
  skillIds: z.array(UuidSchema).optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().positive().optional(),
  topP: z.number().min(0).max(1).optional(),
  presencePenalty: z.number().min(-2).max(2).optional(),
  frequencyPenalty: z.number().min(-2).max(2).optional(),
});

export const UpdateAgentSchema = z.object({
  id: UuidSchema,
  name: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  emoji: z.string().trim().min(1).max(16).nullable().optional(),
  systemPrompt: z.string().min(1).optional(),
  modelId: UuidSchema.nullable().optional(),
  toolPermissions: z.array(AgentToolPermissionInputSchema).optional(),
  mcpPermissions: z.array(AgentMcpPermissionInputSchema).optional(),
  skillIds: z.array(UuidSchema).optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().positive().optional(),
  topP: z.number().min(0).max(1).optional(),
  presencePenalty: z.number().min(-2).max(2).optional(),
  frequencyPenalty: z.number().min(-2).max(2).optional(),
});

export const QueryAgentByIdSchema = z.object({
  id: UuidSchema,
});

export const DeleteAgentSchema = z.object({
  id: UuidSchema,
});

export const DeleteAgentResponseSchema = z.object({
  success: z.boolean(),
});

export const AgentResponseSchema = z.object({
  id: UuidSchema,
  name: z.string(),
  description: z.string(),
  emoji: z.string().nullable().optional(),
  systemPrompt: z.string(),
  temperature: z.number().nullable().optional(),
  maxTokens: z.number().nullable().optional(),
  topP: z.number().nullable().optional(),
  presencePenalty: z.number().nullable().optional(),
  frequencyPenalty: z.number().nullable().optional(),
  model: AgentModelResponseSchema,
  skills: z.array(AgentSkillResponseSchema).optional(),
  toolPermissions: z.array(AgentToolPermissionResponseSchema).optional(),
  mcpPermissions: z.array(AgentMcpPermissionResponseSchema).optional(),
  inputModalities: z.array(z.string()).nullable().optional(),
  outputModalities: z.array(z.string()).nullable().optional(),
});

export const AgentListResponseSchema = z.array(AgentResponseSchema);
export const QueryAgentByIdResponseSchema = AgentResponseSchema.nullable();
export const UpdateAgentResponseSchema = AgentResponseSchema.nullable();

export type CreateAgentInput = z.infer<typeof CreateAgentSchema>;
export type UpdateAgentInput = z.infer<typeof UpdateAgentSchema> & {
  id: UUID;
};
export type QueryAgentByIdInput = z.infer<typeof QueryAgentByIdSchema>;
export type DeleteAgentInput = z.infer<typeof DeleteAgentSchema>;
export type DeleteAgentResponse = z.infer<typeof DeleteAgentResponseSchema>;
export type AgentResponse = z.infer<typeof AgentResponseSchema>;
export type AgentListResponse = z.infer<typeof AgentListResponseSchema>;
export type AgentToolPermissionInput = z.infer<typeof AgentToolPermissionInputSchema>;
export type AgentMcpPermissionInput = z.infer<typeof AgentMcpPermissionInputSchema>;
