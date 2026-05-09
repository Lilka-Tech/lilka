import type { UUID } from 'node:crypto';
import '@/server/shared/zod/typeorm-zod.schema';
import type { Relation } from 'typeorm';
import { Entity, ManyToOne, PrimaryColumn } from 'typeorm';
import { ZodProperty } from 'typeorm-zod';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

@Entity('agent_tool_permission')
export class AgentToolPermissionEntity {
  @PrimaryColumn('uuid')
  @ZodProperty(UuidSchema)
  agentId!: UUID;

  @PrimaryColumn('uuid')
  @ZodProperty(UuidSchema)
  toolId!: UUID;

  @ManyToOne(() => AgentEntity, { onDelete: 'CASCADE' })
  agent!: Relation<AgentEntity>;

  @ManyToOne(() => ToolEntity, { onDelete: 'CASCADE' })
  tool!: Relation<ToolEntity>;
}
