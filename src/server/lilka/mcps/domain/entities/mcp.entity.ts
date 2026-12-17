import { CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { z } from 'zod';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import { type McpExplorationProfileConfig, NullableMcpExplorationProfileConfigSchema } from '@/server/shared/types/decision-exploration';
import type { UUID } from '@/server/shared/types/uuid';
import { ZodColumn, ZodProperty } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { JsonObjectSchema } from '@/server/shared/zod/zod.schema';
export const McpToolSchema = z.object({
  id: UuidSchema.optional(),
  mcpId: UuidSchema,
  name: z.string().min(1),
  sourceName: z.string().min(1),
  description: z.string(),
  group: z.string().min(1),
  parametersSchema: JsonObjectSchema,
});

export type McpTool = z.infer<typeof McpToolSchema>;

@Entity()
export class McpEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({}, z.string().min(1))
  name!: string;

  @ZodColumn({ type: 'varchar' }, z.enum(McpTransport))
  transport!: McpTransport;

  @ZodColumn({ nullable: true }, z.string().optional())
  command?: string;

  @ZodColumn({ type: 'simple-array', nullable: true }, z.array(z.string()).optional())
  args?: string[];

  @ZodColumn({ nullable: true }, z.string().optional())
  url?: string;

  @ZodColumn({ type: 'simple-json', nullable: true }, z.record(z.string(), z.string()).optional())
  envData?: Record<string, string>;

  @ZodColumn({ type: 'simple-json', nullable: true }, z.array(McpToolSchema).optional())
  tools?: McpTool[];

  /** Optional declarative System 1 read-only exploration facet profile for this MCP server. */
  @ZodColumn({ type: 'simple-json', nullable: true }, NullableMcpExplorationProfileConfigSchema)
  explorationProfile?: McpExplorationProfileConfig | null;

  @ZodColumn({ nullable: true }, z.string().nullable().optional())
  originCapabilityId?: string | null;

  @ZodColumn({ type: 'uuid', nullable: true }, UuidSchema.nullable().optional())
  originProjectId?: UUID | null;

  @ZodColumn({ type: 'boolean', default: false }, z.boolean().default(false))
  isProjectShadow!: boolean;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
