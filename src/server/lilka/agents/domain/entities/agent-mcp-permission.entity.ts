import type { UUID } from 'node:crypto';
import '@/server/shared/zod/typeorm-zod.schema';
import type { Relation } from 'typeorm';
import { Entity, ManyToOne, PrimaryColumn } from 'typeorm';
import { ZodProperty } from 'typeorm-zod';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { McpEntity } from '@/server/lilka/mcp/domain/entities/mcp.entity';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

@Entity('agent_mcp_permission')
export class AgentMcpPermissionEntity {
  @PrimaryColumn('uuid')
  @ZodProperty(UuidSchema)
  agentId!: UUID;

  @PrimaryColumn('uuid')
  @ZodProperty(UuidSchema)
  mcpId!: UUID;

  @ManyToOne(() => AgentEntity, { onDelete: 'CASCADE' })
  agent!: Relation<AgentEntity>;

  @ManyToOne(() => McpEntity, { onDelete: 'CASCADE' })
  mcp!: Relation<McpEntity>;
}
