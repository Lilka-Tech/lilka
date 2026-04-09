import type { Relation } from 'typeorm';
import { Column, Entity, ManyToOne, PrimaryColumn } from 'typeorm';
import { AgentEntity } from '@/server/modules/lilka/agents/domain/entities/agent.entity';
import { ToolEntity } from '@/server/modules/lilka/tools/domain/entities/tool.entity';

@Entity('agent_tool_permission')
export class AgentToolPermissionEntity {
  @PrimaryColumn()
  agentId!: string;

  @PrimaryColumn()
  toolId!: string;

  @Column({ default: false })
  needsApproval!: boolean;

  @ManyToOne(
    () => AgentEntity,
    (agent) => agent.toolPermissions,
    { onDelete: 'CASCADE' },
  )
  agent!: Relation<AgentEntity>;

  @ManyToOne(
    () => ToolEntity,
    (tool) => tool.toolPermissions,
    { onDelete: 'CASCADE' },
  )
  tool!: Relation<ToolEntity>;
}
