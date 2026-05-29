import type { DeepPartial } from 'typeorm';
import { createEntitySchemas } from 'typeorm-zod';
import { z } from 'zod';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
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
        model: true,
        skills: true,
        toolCallPermissions: true,
      })
      .extend({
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

export const AgentResponseSchema = AgentSchemas.full.extend({
  model: z.nullable(AgentSchemas.full.shape.model).optional(),
  skills: z.optional(AgentSchemas.full.shape.skills),
  toolCallPermissions: z.optional(AgentSchemas.full.shape.toolCallPermissions),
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
