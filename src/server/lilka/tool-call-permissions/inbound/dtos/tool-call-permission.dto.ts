import { z } from 'zod';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { AdvisorPolicySchema } from '@/server/shared/types/advisor-policy';
import { createEntitySchemas } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { ToolCallPermissionEntity } from '../../domain/entities/tool-call-permission.entity';

export const ToolCallPermissionSchemas = createEntitySchemas(ToolCallPermissionEntity, {
  omitFromCreate: ['id', 'agent', 'tool', 'mcp'],
  omitFromUpdate: ['id', 'agent', 'tool', 'mcp'],
});

export const GiveToolCallPermissionSchema = z.discriminatedUnion('kind', [
  z.object({
    agentId: UuidSchema,
    kind: z.literal(ToolCallPermissionKind.TOOL),
    toolId: UuidSchema,
  }),
  z.object({
    agentId: UuidSchema,
    kind: z.literal(ToolCallPermissionKind.MCP),
    mcpId: UuidSchema,
  }),
  z.object({ agentId: UuidSchema, kind: z.literal(ToolCallPermissionKind.ADVISOR), advisorAgentId: UuidSchema, advisorPolicy: AdvisorPolicySchema.optional() }),
  z.object({
    agentId: UuidSchema,
    kind: z.literal(ToolCallPermissionKind.SKILL),
    skillId: UuidSchema,
  }),
]);

export const RemoveToolCallPermissionSchema = GiveToolCallPermissionSchema;

export const ToolCallPermissionResponseSchema = ToolCallPermissionSchemas.full;

export type GiveToolCallPermissionInput = z.infer<typeof GiveToolCallPermissionSchema>;
export type RemoveToolCallPermissionInput = z.infer<typeof RemoveToolCallPermissionSchema>;
export type ToolCallPermissionResponse = z.infer<typeof ToolCallPermissionResponseSchema>;
