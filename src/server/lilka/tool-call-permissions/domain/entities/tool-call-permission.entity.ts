import { Entity, ManyToOne, PrimaryGeneratedColumn, type Relation, Unique } from 'typeorm';
import { z } from 'zod';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { type AdvisorPolicy, AdvisorPolicySchema } from '@/server/shared/types/advisor-policy';
import type { UUID } from '@/server/shared/types/uuid';
import { ZodColumn, ZodProperty } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableUuidSchema } from '@/server/shared/zod/zod.schema';
import { ToolCallPermissionKind } from '../../../../shared/enums/tools/tool-call-permission-kind.enum';

@Entity('tool_call_permission')
@Unique('UQ_tool_call_permission_tool', ['agentId', 'kind', 'toolId'])
@Unique('UQ_tool_call_permission_mcp', ['agentId', 'kind', 'mcpId'])
@Unique('UQ_tool_call_permission_skill', ['agentId', 'kind', 'skillId'])
@Unique('UQ_tool_call_permission_advisor', ['agentId', 'kind', 'advisorAgentId'])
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

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  skillId?: UUID | null;

  /** Target advisor agent for `kind = advisor`. Null for other kinds. */
  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  advisorAgentId?: UUID | null;

  @ZodColumn({ type: 'simple-json', nullable: true }, AdvisorPolicySchema.nullable().optional())
  advisorPolicy?: AdvisorPolicy | null;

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

  @ManyToOne(() => SkillEntity, { onDelete: 'CASCADE', nullable: true })
  skill?: Relation<SkillEntity> | null;

  /**
   * The advisor agent referenced by `advisorAgentId`. Deleting the advisor cascades this
   * permission away so the caller never keeps a dangling advisor tool.
   */
  @ManyToOne(() => AgentEntity, { onDelete: 'CASCADE', nullable: true })
  advisorAgent?: Relation<AgentEntity> | null;
}
