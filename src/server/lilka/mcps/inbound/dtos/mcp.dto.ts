import type { DeepPartial } from 'typeorm';
import { z } from 'zod';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import { McpExplorationPreviewSchema, NullableMcpExplorationProfileConfigSchema } from '@/server/shared/types/decision-exploration';
import type { UUID } from '@/server/shared/types/uuid';
import { createEntitySchemas } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { McpEntity, McpToolSchema } from '../../domain/entities/mcp.entity';
import { McpSecurityPolicyService } from '../../domain/services/mcp-security-policy.service';

const mcpSecurityPolicy = new McpSecurityPolicyService();

export const McpSchemas = createEntitySchemas(McpEntity, {
  omitFromCreate: ['id', 'tools', 'createdAt', 'updatedAt'],
  omitFromUpdate: ['id', 'tools', 'createdAt', 'updatedAt'],
});

const McpTransportSchema = z.enum(McpTransport);

const CreateMcpBaseSchema = z.object({
  name: z.string().trim().min(1),
  transport: McpTransportSchema,
  command: z.string().optional(),
  args: z.array(z.string()).optional(),
  url: z.string().url().optional(),
  envData: z.record(z.string(), z.string()).optional(),
  explorationProfile: NullableMcpExplorationProfileConfigSchema,
});

export const CreateMcpSchema = CreateMcpBaseSchema.superRefine((value, ctx) => {
  try {
    mcpSecurityPolicy.validateConfig(value);
  } catch (error) {
    ctx.addIssue({
      code: 'custom',
      path: [value.transport === McpTransport.STDIO ? 'command' : 'url'],
      message: error instanceof Error ? error.message : 'Invalid MCP configuration',
    });
  }
});

export const UpdateMcpSchema = z
  .object({
    id: UuidSchema,
  })
  .and(
    CreateMcpBaseSchema.partial().superRefine((value, ctx) => {
      if (!value.transport) return;

      try {
        mcpSecurityPolicy.validateConfig(value);
      } catch (error) {
        ctx.addIssue({
          code: 'custom',
          message: error instanceof Error ? error.message : 'Invalid MCP configuration',
        });
      }
    }),
  );

export const QueryMcpByIdSchema = z.object({
  id: UuidSchema,
});

export const DeleteMcpSchema = z.object({
  id: UuidSchema,
});

export const ConnectMcpSchema = z.object({
  id: UuidSchema,
});

export const DisconnectMcpSchema = z.object({
  id: UuidSchema,
});

export const McpToolResponseSchema = McpToolSchema;
export const McpResponseSchema = McpSchemas.full.extend({
  connectionStatus: z.enum(['connected', 'disconnected']),
  transport: McpTransportSchema,
  command: z.string().nullable().optional(),
  args: z.array(z.string()).nullable().optional(),
  url: z.string().nullable().optional(),
  envData: z.record(z.string(), z.string()).nullable().optional(),
  tools: z.array(McpToolResponseSchema).nullable().optional(),
  explorationProfile: NullableMcpExplorationProfileConfigSchema,
});
export const McpExplorationPreviewResponseSchema = McpExplorationPreviewSchema;
export const McpCatalogResponseSchema = McpResponseSchema.pick({
  id: true,
  name: true,
  transport: true,
  command: true,
  url: true,
  originCapabilityId: true,
  originProjectId: true,
  isProjectShadow: true,
  connectionStatus: true,
})
  .extend({ toolCount: z.number().int().nonnegative() })
  .array();
export const McpListResponseSchema = z.array(McpResponseSchema);

export type CreateMcpInput = z.infer<typeof CreateMcpSchema>;
export type UpdateMcpInput = z.infer<typeof UpdateMcpSchema> &
  DeepPartial<McpEntity> & {
    id: UUID;
  };
export type QueryMcpByIdInput = z.infer<typeof QueryMcpByIdSchema>;
export type DeleteMcpInput = z.infer<typeof DeleteMcpSchema>;
export type ConnectMcpInput = z.infer<typeof ConnectMcpSchema>;
export type DisconnectMcpInput = z.infer<typeof DisconnectMcpSchema>;
export type McpResponse = z.infer<typeof McpResponseSchema>;
export type McpListResponse = z.infer<typeof McpListResponseSchema>;
