import { createEntitySchemas } from 'typeorm-zod';
import { z } from 'zod';
import { ToolCallPermissionEntity } from '../../domain/entities/tool-call-permission.entity';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';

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
]);

export const RemoveToolCallPermissionSchema = GiveToolCallPermissionSchema;

export const ToolCallPermissionResponseSchema = ToolCallPermissionSchemas.full;

export type GiveToolCallPermissionInput = z.infer<typeof GiveToolCallPermissionSchema>;
export type RemoveToolCallPermissionInput = z.infer<typeof RemoveToolCallPermissionSchema>;
export type ToolCallPermissionResponse = z.infer<typeof ToolCallPermissionResponseSchema>;
