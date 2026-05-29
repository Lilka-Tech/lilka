import type { UUID } from '@/server/shared/types/uuid';
import '@/server/shared/zod/typeorm-zod.schema';
import { Check, Entity, ManyToOne, PrimaryGeneratedColumn, type Relation, Unique } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableUuidSchema } from '@/server/shared/zod/zod.schema';
import { ToolCallPermissionKind } from '../../../../shared/enums/tools/tool-call-permission-kind.enum';

@Entity('tool_call_permission')
@Check(
  'CHK_tool_call_permission_target',
  `("kind" = 'tool' AND "toolId" IS NOT NULL AND "mcpId" IS NULL) OR ("kind" = 'mcp' AND "mcpId" IS NOT NULL AND "toolId" IS NULL)`,
)
@Unique('UQ_tool_call_permission_tool', ['agentId', 'kind', 'toolId'])
@Unique('UQ_tool_call_permission_mcp', ['agentId', 'kind', 'mcpId'])
export class ToolCallPermissionEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'uuid' }, UuidSchema)
  agentId!: UUID;

  @ZodColumn({ type: 'varchar' }, z.enum(ToolCallPermissionKind))
  kind!: ToolCallPermissionKind;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  toolId?: UUID | null;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  mcpId?: UUID | null;

  @ManyToOne(
    () => AgentEntity,
    (agent) => agent.toolCallPermissions,
    { onDelete: 'CASCADE' },
  )
  agent!: Relation<AgentEntity>;

  @ManyToOne(() => ToolEntity, { onDelete: 'CASCADE', nullable: true })
  tool?: Relation<ToolEntity> | null;

  @ManyToOne(() => McpEntity, { onDelete: 'CASCADE', nullable: true })
  mcp?: Relation<McpEntity> | null;
}
