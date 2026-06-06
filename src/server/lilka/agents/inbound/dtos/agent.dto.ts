import type { DeepPartial } from 'typeorm';
import { createEntitySchemas } from 'typeorm-zod';
import { z } from 'zod';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ModelResponseSchema } from '@/server/lilka/models/inbound/dtos/model.dto';
import { SkillResponseSchema, toSkillResponse } from '@/server/lilka/skills/inbound/dtos/skill.dto';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

export const AgentSchemas = createEntitySchemas(AgentEntity, {
  omitFromCreate: ['id'],
  omitFromUpdate: ['id'],
});

const AgentToolCallPermissionInputSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('tool'),
    toolId: UuidSchema,
  }),
  z.object({
    kind: z.literal('mcp'),
    mcpId: UuidSchema,
  }),
]);

export const CreateAgentSchema = AgentSchemas.create.extend({
  type: z.enum(AgentType).default(AgentType.INTERNAL),
  acpCommand: z.string().nullable().optional(),
  acpArgs: z.string().nullable().optional(),
  acpEnv: z.string().nullable().optional(),
  modelId: UuidSchema.optional(),
  skillIds: z.array(UuidSchema).optional(),
  toolCallPermissions: z.array(AgentToolCallPermissionInputSchema).optional(),
});

export const UpdateAgentSchema = z
  .object({
    id: UuidSchema,
  })
  .and(
    AgentSchemas.patch
      .omit({
        id: true,
      })
      .extend({
        type: z.enum(AgentType).optional(),
        acpCommand: z.string().nullable().optional(),
        acpArgs: z.string().nullable().optional(),
        acpEnv: z.string().nullable().optional(),
        modelId: UuidSchema.nullable().optional(),
        skillIds: z.array(UuidSchema).optional(),
        toolCallPermissions: z.array(AgentToolCallPermissionInputSchema).optional(),
      }),
  );

export const QueryAgentByIdSchema = z.object({
  id: UuidSchema,
});

export const DeleteAgentSchema = z.object({
  id: UuidSchema,
});

export const AgentToolCallPermissionResponseSchema = z.object({
  id: UuidSchema,
  agentId: UuidSchema,
  kind: z.enum(ToolCallPermissionKind),
  toolId: UuidSchema.nullable().optional(),
  mcpId: UuidSchema.nullable().optional(),
});

export const AgentResponseSchema = z.object({
  id: UuidSchema,
  type: z.enum(AgentType),
  name: z.string().min(1),
  description: z.string().min(1),
  emoji: z.string().nullable().optional(),
  systemPrompt: z.string().nullable().optional(),
  acpCommand: z.string().nullable().optional(),
  acpArgs: z.string().nullable().optional(),
  acpEnv: z.string().nullable().optional(),
  toolUseMode: AgentSchemas.full.shape.toolUseMode,
  skillUseMode: AgentSchemas.full.shape.skillUseMode,
  mcpUseMode: AgentSchemas.full.shape.mcpUseMode,
  model: ModelResponseSchema.nullable().optional(),
  skills: SkillResponseSchema.array().optional(),
  temperature: z.number().nullable().optional(),
  maxTokens: z.number().int().positive().nullable().optional(),
  topP: z.number().nullable().optional(),
  presencePenalty: z.number().nullable().optional(),
  frequencyPenalty: z.number().nullable().optional(),
  reasoningEffort: z.number().min(0).max(1).nullable().optional(),
  toolCallPermissions: AgentToolCallPermissionResponseSchema.array().optional(),
});

export const AgentListResponseSchema = z.array(AgentResponseSchema);

export type CreateAgentInput = z.infer<typeof CreateAgentSchema>;

export type UpdateAgentInput = z.infer<typeof UpdateAgentSchema> &
  DeepPartial<AgentEntity> & {
    id: UUID;
  };

export type QueryAgentByIdInput = z.infer<typeof QueryAgentByIdSchema>;
export type DeleteAgentInput = z.infer<typeof DeleteAgentSchema>;
export type AgentResponse = z.infer<typeof AgentResponseSchema>;
export type AgentListResponse = z.infer<typeof AgentListResponseSchema>;
export type FullAgent = z.infer<typeof AgentSchemas.full>;
export type AgentToolCallPermissionInput = z.infer<typeof AgentToolCallPermissionInputSchema>;

export function toAgentResponse(entity: AgentEntity): AgentResponse {
  return {
    id: entity.id,
    type: entity.type,
    name: entity.name,
    description: entity.description,
    emoji: entity.emoji ?? null,
    systemPrompt: entity.systemPrompt ?? null,
    acpCommand: entity.acpCommand ?? null,
    acpArgs: entity.acpArgs ?? null,
    acpEnv: entity.acpEnv ?? null,
    toolUseMode: entity.toolUseMode,
    skillUseMode: entity.skillUseMode,
    mcpUseMode: entity.mcpUseMode,
    model: entity.model
      ? {
          id: entity.model.id,
          name: entity.model.name,
          supportsTools: entity.model.supportsTools,
          supportsStreaming: entity.model.supportsStreaming,
          contextWindow: entity.model.contextWindow,
          inputModalities: entity.model.inputModalities,
          outputModalities: entity.model.outputModalities,
          openRouterId: entity.model.openRouterId,
          pricePerMTokensIn: entity.model.pricePerMTokensIn,
          pricePerMTokensOut: entity.model.pricePerMTokensOut,
          provider: entity.model.provider
            ? {
                id: entity.model.provider.id,
                name: entity.model.provider.name,
              }
            : null,
        }
      : null,
    skills: entity.skills?.map((skill) => toSkillResponse(skill)),
    temperature: entity.temperature ?? null,
    maxTokens: entity.maxTokens ?? null,
    topP: entity.topP ?? null,
    presencePenalty: entity.presencePenalty ?? null,
    frequencyPenalty: entity.frequencyPenalty ?? null,
    reasoningEffort: entity.reasoningEffort ?? null,
    toolCallPermissions: entity.toolCallPermissions?.map((permission) => ({
      id: permission.id,
      agentId: permission.agentId,
      kind: permission.kind,
      toolId: permission.toolId ?? null,
      mcpId: permission.mcpId ?? null,
    })),
  };
}

export function toAgentListResponse(entities: AgentEntity[]): AgentListResponse {
  return entities.map((entity) => toAgentResponse(entity));
}
